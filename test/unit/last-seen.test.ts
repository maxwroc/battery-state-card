import { getLastSeen, processHistory } from "../../src/last-seen";
import { HomeAssistantExt } from "../../src/type-extensions";

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;
const now = Date.now();
const start = now - 40 * minute;

const iso = (time: number) => new Date(time).toISOString();
const row = (state: string, time: number, a?: IMap<any>) => ({ s: state, lu: time / 1000, a });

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
        get: (attribute?: string, siblings = [{ entity_id: `${prefix}_temperature` }]) => getLastSeen(hass, `${prefix}_battery`, siblings, attribute),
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

    test("unavailable: attributes are not requested when level is in the state", async () => {
        const { get, requests } = createHass(["unavailable", restored], ["unavailable", restored], {
            "sensor.battery": [row("95", now - 3 * hour, { other: 45 }), row("unavailable", now - 2 * hour)],
        });
        await get();
        expect(requests.length).toBe(1);
        expect((await get("other"))?.attributes).toEqual({ other: 45 });
    });

    test("result is not shared between lookups with different siblings", async () => {
        const { get } = createHass(["85", restored], ["20", restored], {
            "sensor.battery": [row("85", now - 5 * hour)],
            "sensor.temperature": [row("20", now - 2 * hour)],
        });
        expect((await get(undefined, []))?.time).toBe(now - 5 * hour);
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
        const hass = createHass(["85", restored], ["20", restored], {}, "ble", () => new Promise(() => {}));
        const first = hass.get();
        await new Promise(resolve => setTimeout(resolve, 1500));
        const secondStart = Date.now();
        expect(await hass.get()).toBeUndefined();
        expect(await first).toBeUndefined();
        expect(Date.now() - secondStart).toBeLessThan(1000);
        expect(await hass.get()).toBeUndefined();
        expect(Date.now() - secondStart).toBeLessThan(1000);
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
        ["state at the start of the window is not a report", [row("85", now - day)], undefined],
        ["no history", undefined, undefined],
    ])("%s", (_, history, expected) => {
        expect(processHistory(history, now - day).time).toBe(expected);
    });
});
