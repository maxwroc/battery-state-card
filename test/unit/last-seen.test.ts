import { getLastSeen, processHistory } from "../../src/last-seen";
import { HomeAssistantExt } from "../../src/type-extensions";

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const now = Date.now();
const start = now - 40 * minute;

const iso = (time: number) => new Date(time).toISOString();
const row = (state: string, time: number, a?: IMap<any>) => ({ s: state, lu: time / 1000, a });
/** Update without a change of the state */
const update = (state: string, time: number) => ({ ...row(state, time), lc: (time - day) / 1000 });

let id = 0;

/**
 * Creates hass with battery and temperature sensor on the same device. HA was started 40 minutes ago.
 */
const createHass = (battery: [string, number], temperature: [string, number], history: IMap<{ s: string, lu: number }[]>, temperaturePlatform = "ble", respond?: () => Promise<any>) => {
    const prefix = `sensor.device_${++id}`;
    const requests: any[] = [];
    const state = (entityId: string, [value, time]: [string, number]) =>
        ({ entity_id: entityId, state: value, attributes: {}, last_changed: iso(time), last_updated: iso(time) });

    const hass = <HomeAssistantExt><any>{
        states: {
            "sensor.start": state("sensor.start", ["1", start]),
            [`${prefix}_battery`]: state(`${prefix}_battery`, battery),
            [`${prefix}_temperature`]: state(`${prefix}_temperature`, temperature),
        },
        entities: {
            [`${prefix}_battery`]: { platform: "ble" },
            [`${prefix}_temperature`]: { platform: temperaturePlatform },
        },
        callWS: async (msg: any) => {
            requests.push(msg);
            if (respond) {
                return respond();
            }
            const from = Date.parse(msg.start_time);
            const result: any = {};
            msg.entity_ids.forEach((entityId: string) => {
                const all = history["sensor." + entityId.replace(`${prefix}_`, "")] || [];
                const before = all.filter(r => r.lu * 1000 < from).slice(-1).map(r => ({ ...r, lu: from / 1000 }));
                result[entityId] = [...before, ...all.filter(r => r.lu * 1000 >= from)];
            });
            return result;
        },
    };

    return {
        requests,
        setTemperature: (value: [string, number]) => hass.states = <any>{ ...hass.states, [`${prefix}_temperature`]: state(`${prefix}_temperature`, value) },
        get: (siblings: ISiblingEntity[] = [{ entity_id: `${prefix}_temperature` }], onChange?: () => void) => getLastSeen(hass, `${prefix}_battery`, siblings, onChange),
        hass,
        prefix,
    };
}

const restored = start + 10 * 1000;

describe("Last seen", () => {

    test("live time, no history request", async () => {
        const { get, requests } = createHass(["80", now - minute], ["20", restored], {});
        expect(await get()).toEqual({ time: Date.parse(iso(now - minute)), state: "80" });
        expect(requests.length).toBe(0);
    });

    test("live time of other entity from the same device", async () => {
        const { get, requests } = createHass(["100", restored], ["20", now - minute], {});
        expect((await get())?.time).toBe(Date.parse(iso(now - minute)));
        expect(requests.length).toBe(0);
    });

    test("entity from other integration is ignored", async () => {
        const { get } = createHass(["100", restored], ["20", now - minute], {
            "sensor.battery": [row("100", now - 5 * hour)],
        }, "template");
        expect((await get())?.time).toBe(now - 5 * hour);
    });

    test("restored value: time from the history", async () => {
        const { get, requests } = createHass(["85", restored], ["20", restored], {
            "sensor.battery": [row("85", now - 5 * hour)],
            "sensor.temperature": [row("20", now - 2 * hour)],
        });
        expect(await get()).toEqual({ time: now - 2 * hour, state: "85" });
        expect(requests.length).toBe(1);
        await get();
        expect(requests.length).toBe(1);
    });

    test("silent for days: longer history", async () => {
        const { get, requests } = createHass(["85", restored], ["20", restored], {
            "sensor.battery": [row("90", now - 6 * day), row("85", now - 3 * day)],
        });
        expect((await get())?.time).toBe(now - 3 * day);
        expect(requests.length).toBe(2);
    });

    test("no report in the available history", async () => {
        const { get } = createHass(["85", restored], ["20", restored], { "sensor.battery": [row("85", now - 60 * day)] });
        expect(await get()).toEqual({ time: undefined, state: "85" });
    });

    test("unavailable: last known level", async () => {
        const { get } = createHass(["unavailable", now - 10 * minute], ["unavailable", now - 10 * minute], {
            "sensor.battery": [row("98", now - 9 * hour), row("95", now - 3 * hour), row("unavailable", now - 2 * hour)],
        });
        expect(await get()).toMatchObject({ time: now - 3 * hour, state: "95" });
    });

    test.each(["45%", "ok"])("unavailable: last known non-numeric state (%s)", async state => {
        const { get } = createHass(["unavailable", restored], ["unavailable", restored], {
            "sensor.battery": [row(state, now - 3 * hour), row("unavailable", now - 2 * hour)],
        });
        expect(await get()).toMatchObject({ time: now - 3 * hour, state });
    });

    test("unavailable: last known attributes", async () => {
        const { get, requests } = createHass(["unavailable", restored], ["unavailable", restored], {
            "sensor.battery": [row("home", now - 3 * hour, { battery_level: 45 }), row("unavailable", now - 2 * hour)],
        });
        expect((await get())?.attributes).toEqual({ battery_level: 45 });
        // separate request, only for the battery entity
        expect(requests.length).toBe(2);
        expect(requests[1]).toMatchObject({ no_attributes: false, end_time: iso(now - 2 * hour) });
        expect(requests[1].entity_ids.length).toBe(1);
    });

    test("unavailable: attributes when the state is numeric", async () => {
        const { get } = createHass(["unavailable", restored], ["unavailable", restored], {
            "sensor.battery": [row("21", now - 3 * hour, { battery_level: 80 }), row("unavailable", now - 2 * hour)],
        });
        expect(await get()).toMatchObject({ state: "21", attributes: { battery_level: 80 } });
    });

    test("unavailable: change not saved by the recorder yet", async () => {
        const changed = now - 10 * 1000;
        const history = { "sensor.battery": [row("21", now - 3 * hour, { battery_level: 80 })] };
        const { get, requests } = createHass(["unavailable", changed], ["unavailable", restored], history);
        const timeouts = jest.spyOn(<any>globalThis, "setTimeout");
        const onChange = jest.fn();
        expect((await get(undefined, onChange))?.attributes).toEqual({ battery_level: 80 });
        expect(requests[1].end_time).toBe(iso(changed));

        // the last report was missing in the first response
        const retry = timeouts.mock.calls.find((args: any) => args[1] === minute)![0] as () => void;
        timeouts.mockRestore();
        history["sensor.battery"].push(row("20", changed - 1000, { battery_level: 79 }), row("unavailable", changed));
        expect(onChange).not.toHaveBeenCalled();
        retry();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(await get()).toMatchObject({ time: changed - 1000, state: "20", attributes: { battery_level: 79 } });
    });

    test("available entity: no request for the attributes", async () => {
        const { get, requests } = createHass(["85", restored], ["20", restored], { "sensor.battery": [row("85", now - 3 * hour)] });
        await get();
        expect(requests.length).toBe(1);
    });

    test("updates of the attributes only are reports", async () => {
        const { get, requests } = createHass(["100", restored], ["20", restored], {
            "sensor.battery": [row("100", now - 5 * hour), update("100", now - 2 * hour), row("100", restored)],
        });
        expect((await get())?.time).toBe(now - 2 * hour);
        expect(requests[0].minimal_response).toBe(false);
    });

    test.each([true, false])("Battery Notes entity: entities of the source integration (source known: %s)", async isSourceKnown => {
        const mirror = createHass(["100", restored], ["20", now - minute], {}, "ble");
        const { hass, prefix } = mirror;
        hass.entities[`${prefix}_battery`].platform = "battery_notes";
        if (isSourceKnown) {
            hass.states[`${prefix}_battery`].attributes = <any>{ source_entity_id: `${prefix}_temperature` };
        }
        expect((await mirror.get([{ entity_id: `${prefix}_temperature`, device_class: "battery" }]))?.time).toBe(Date.parse(iso(now - minute)));
    });

    test("result is not shared between lookups with different siblings", async () => {
        const { get } = createHass(["85", restored], ["20", restored], {
            "sensor.battery": [row("85", now - 5 * hour)],
            "sensor.temperature": [row("20", now - 2 * hour)],
        });
        expect((await get([]))?.time).toBe(now - 5 * hour);
        expect((await get())?.time).toBe(now - 2 * hour);
    });

    test("other entity reported after the lookup and became unavailable", async () => {
        const history = {
            "sensor.battery": [row("85", now - 5 * hour)],
            "sensor.temperature": [row("20", now - 4 * hour)],
        };
        const { get, setTemperature, requests } = createHass(["85", restored], ["20", restored], history);
        expect((await get())?.time).toBe(now - 4 * hour);

        setTemperature(["21", now - 10 * minute]);
        history["sensor.temperature"].push(row("21", now - 10 * minute), row("unavailable", now - minute));
        expect((await get())?.time).toBe(Date.parse(iso(now - 10 * minute)));
        expect(requests.length).toBe(1);

        setTemperature(["unavailable", now - minute]);
        expect((await get())?.time).toBe(now - 10 * minute);
        expect(requests.length).toBe(2);
    });

    test("slow history: time limit is common for all the updates", async () => {
        let respond: (value: any) => void;
        const hass = createHass(["85", restored], ["20", restored], {}, "ble", () => new Promise(resolve => respond = resolve));
        const onChange = jest.fn();
        const first = hass.get(undefined, onChange);
        await new Promise(resolve => setTimeout(resolve, 1500));
        const secondStart = Date.now();
        expect(await hass.get(undefined, onChange)).toBeUndefined();
        expect(await first).toBeUndefined();
        expect(Date.now() - secondStart).toBeLessThan(1000);
        expect(await hass.get()).toBeUndefined();
        expect(Date.now() - secondStart).toBeLessThan(1000);

        expect(onChange).not.toHaveBeenCalled();
        respond!({ [`${hass.prefix}_battery`]: [row("85", now - 5 * hour)] });
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(onChange).toHaveBeenCalledTimes(1);
        expect((await hass.get())?.time).toBe(now - 5 * hour);
    });

    test("failed history request", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.useFakeTimers({ doNotFake: ["setTimeout", "Date"] });
        const { get } = createHass(["85", restored], ["20", restored], <any>null);
        expect(await get()).toBeUndefined();
        jest.useRealTimers();
        warn.mockRestore();
    });
});

describe("Process history", () => {
    test.each([
        ["same value after short gap is restored", [row("85", now - 5 * hour), row("unavailable", start - 1000), row("85", start)], now - 5 * hour],
        ["same value after long gap is a report", [row("85", now - 5 * hour), row("unavailable", now - 3 * hour), row("85", start)], start],
        ["different value after short gap is a report", [row("85", now - 5 * hour), row("unknown", start - 1000), row("84", start)], start],
        ["the same value created again without a gap is restored", [row("85", now - 5 * hour), row("85", start)], now - 5 * hour],
        ["update of the attributes is a report", [row("85", now - 5 * hour), update("85", now - 4 * hour)], now - 4 * hour],
        ["update of the attributes right after the start is not a report", [row("85", now - 5 * hour), row("85", start), update("85", start + minute)], now - 5 * hour],
        ["update of the attributes later after the start is a report", [row("85", now - 5 * hour), row("85", start), update("85", start + 10 * minute)], start + 10 * minute],
        ["state at the start of the window is not a report", [row("85", now - day)], undefined],
        ["no history", undefined, undefined],
    ])("%s", (_, history, expected) => {
        expect(processHistory(history, now - day).time).toBe(expected);
    });
});
