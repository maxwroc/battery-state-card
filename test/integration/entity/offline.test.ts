import { expect } from '@esm-bundle/chai';
import { BatteryStateCard } from "../../../src/custom-elements/battery-state-card";
import { BatteryStateEntity } from "../../../src/custom-elements/battery-state-entity";
import { CardElements, EntityElements, HomeAssistantMock } from "../../helpers";

const hour = 60 * 60 * 1000;
const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * hour).toISOString();

/** HA started 1 hour ago, the history has given states */
const createHass = <T extends BatteryStateEntity | BatteryStateCard>(history: IMap<[string, number][]>) => {
    const hass = new HomeAssistantMock<T>();
    hass.addEntity("start", "1", undefined, "sensor").setLastChanged(iso(1));
    hass.mockFunc("callWS", async () => {
        const result: IMap<{ s: string, lu: number }[]> = {};
        Object.keys(history).forEach(id =>
            result[id] = history[id].map(([s, hoursAgo]) => ({ s, lu: Date.parse(iso(hoursAgo)) / 1000 })));
        return result;
    });

    const add = (name: string, state: string, hoursAgo: number) => {
        const entity = hass.addEntity(name, state, { device_class: "battery" }, "sensor");
        entity.setLastChanged(iso(hoursAgo));
        entity.setLastUpdated(iso(hoursAgo));
        return entity.entity_id;
    };

    return { hass, add };
}

const iconColor = (card: BatteryStateEntity) => card.shadowRoot!.querySelector<HTMLElement>("ha-icon")!.getAttribute("style");

it("Unavailable device is shown with the last known level", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({ "sensor.speaker": [["95", 3], ["unavailable", 2]] });
    const card = hass.addCard("battery-state-entity", {
        entity: add("speaker", "unavailable", 1),
        secondary_info: "{last_seen}",
        offline: { color: "#123456" },
    });
    await card.cardUpdated;
    await card.updateComplete;

    const entity = new EntityElements(card);
    expect(entity.stateText).to.equal("95 %");
    expect(entity.iconName).to.equal("mdi:battery");
    expect(entity.secondaryInfo?.querySelector("ha-relative-time")).to.not.equal(null);
    expect(iconColor(card)).to.contain("#123456");
});

it("Device without a report for a longer time is offline", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({ "sensor.tablet": [["85", 60]] });
    const card = hass.addCard("battery-state-entity", {
        entity: add("tablet", "85", 1),
        offline: { after: "2d", color: "#123456" },
    });
    await card.cardUpdated;
    await card.updateComplete;

    expect(new EntityElements(card).stateText).to.equal("85 %");
    expect(iconColor(card)).to.contain("#123456");
});

it("Unavailable device without offline settings", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    const card = hass.addCard("battery-state-entity", { entity: add("other", "unavailable", 1) });
    await card.cardUpdated;
    await card.updateComplete;

    expect(new EntityElements(card).stateText).to.equal("Unavailable");
});

it("Offline devices can be sorted to the top", async () => {
    const { hass, add } = createHass<BatteryStateCard>({ "sensor.off": [["95", 3], ["unavailable", 2]] });
    const card = hass.addCard("battery-state-card", {
        entities: [add("low", "10", 0), add("off", "unavailable", 1), add("high", "90", 0)],
        offline: {},
        sort: <any>[{ by: "entity.computed.offline", desc: true }, "state"],
    });
    await card.cardUpdated;
    await card.updateComplete;

    expect(new CardElements(card).items.map(i => i.nameText)).to.eql(["Off", "Low", "High"]);
});

it("Last known level from the attribute", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    const entityId = add("tracker", "unavailable", 1);
    hass.mockFunc("callWS", async () => ({ [entityId]: [
        { s: "home", lu: Date.parse(iso(3)) / 1000, a: { battery_level: 45 } },
        { s: "unavailable", lu: Date.parse(iso(2)) / 1000 },
    ] }));
    const card = hass.addCard("battery-state-entity", { entity: entityId, offline: {} });
    await card.cardUpdated;
    await card.updateComplete;

    expect(new EntityElements(card).stateText).to.equal("45 %");
});

it("Late history result does not overwrite newer update", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    const entityId = add("late", "unavailable", 1);
    let respond: (value: any) => void;
    let requested: () => void;
    const requestSent = new Promise<void>(resolve => requested = resolve);
    hass.mockFunc("callWS", () => new Promise(resolve => { respond = resolve; requested(); }));

    const card = hass.addCard("battery-state-entity", { entity: entityId, offline: {} });
    const updated = card.cardUpdated;
    await requestSent;

    // device is back when the history is still loading
    const newHass: any = { ...card.hass, states: { ...card.hass!.states } };
    const now = iso(0);
    newHass.states[entityId] = { ...newHass.states[entityId], state: "80", last_changed: now, last_updated: now };
    card.hass = newHass;
    await updated;

    respond!({ [entityId]: [{ s: "95", lu: Date.parse(iso(3)) / 1000 }, { s: "unavailable", lu: Date.parse(iso(2)) / 1000 }] });
    await new Promise(resolve => setTimeout(resolve, 50));
    await card.updateComplete;

    expect(new EntityElements(card).stateText).to.equal("80 %");
    expect(card.accessor.attributes?.device_class).to.equal("battery");
});

it("Device becomes offline without any update from HA", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    const entityId = add("silent", "85", 0);
    // 2 days will pass in 0.5 s, the card checks it 1 s later
    const seen = new Date(Date.now() - 48 * hour + 500).toISOString();
    const card = hass.addCard("battery-state-entity", { entity: entityId, offline: { after: "2d", color: "#123456" } });
    const states = card.hass!.states;
    Object.keys(states).forEach(id => states[id].last_changed = iso(100));
    states[entityId].last_updated = seen;
    await card.cardUpdated;
    await card.updateComplete;
    expect(iconColor(card)).to.not.contain("#123456");

    await card.cardUpdated;
    await card.updateComplete;
    expect(iconColor(card)).to.contain("#123456");
});

/** Silent device which becomes offline in a moment */
const createSilent = (type: "battery-state-card" | "battery-state-entity", after: string, afterHours: number) => {
    const { hass, add } = createHass<any>({});
    const ids = [add("low", "10", 0), add("silent", "85", 0)];
    Object.values(hass.hass.states).forEach(s => s.last_changed = iso(afterHours + 100));
    hass.hass.states[ids[1]].last_updated = new Date(Date.now() - afterHours * hour + 500).toISOString();
    const settings = { offline: { after, color: "#123456" }, secondary_info: "{last_seen}" };
    const card = type === "battery-state-entity"
        ? hass.addCard(type, <any>{ entity: ids[1], ...settings })
        : hass.addCard(type, <any>{ entities: ids, sort: [{ by: "entity.computed.offline", desc: true }, "state"], ...settings });
    return { hass, card };
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

it("Card: device becomes offline and goes to the top without any update from HA", async () => {
    const { card } = createSilent("battery-state-card", "2d", 48);
    await card.cardUpdated;
    await card.updateComplete;
    expect(new CardElements(card).items.map(i => i.nameText)).to.eql(["Low", "Silent"]);

    await wait(2500);
    expect(new CardElements(card).items.map(i => i.nameText)).to.eql(["Silent", "Low"]);
    expect(iconColor(card.shadowRoot!.querySelector("battery-state-entity"))).to.contain("#123456");
});

it("Card: device hidden until it is offline", async () => {
    const { hass, add } = createHass<BatteryStateCard>({});
    const id = add("silent", "85", 0);
    Object.values(hass.hass.states).forEach(s => s.last_changed = iso(100));
    hass.hass.states[id].last_updated = new Date(Date.now() - 48 * hour + 500).toISOString();
    const card = hass.addCard("battery-state-card", <any>{
        entities: [id],
        offline: { after: "2d" },
        filter: { exclude: [{ name: "computed.offline", value: false }] },
    });
    await card.cardUpdated;
    await card.updateComplete;
    expect(card.list.length).to.equal(0);

    await wait(2500);
    expect(card.list.length).to.equal(1);
});

["battery-state-card", "battery-state-entity"].forEach(type => it(`Device became offline when ${type} was not in the DOM`, async () => {
    const { card } = createSilent(<any>type, "2d", 48);
    await card.cardUpdated;
    card.remove();
    await wait(2000);
    const row = () => type === "battery-state-entity" ? card : card.shadowRoot!.querySelector("battery-state-entity");

    document.body.appendChild(card);
    await wait(300);
    expect(iconColor(row())).to.contain("#123456");
}));

it("Time longer than the browser timer limit does not cause constant updates", async () => {
    const { card } = createSilent("battery-state-card", "60d", 24);
    await card.cardUpdated;
    let updates = 0;
    const original = card.internalUpdate;
    card.internalUpdate = function (...args: any[]) { updates++; return original.apply(this, args); };
    const delays: number[] = [];
    const setTimeoutOriginal = window.setTimeout;
    window.setTimeout = <any>((f: any, ms: number) => { delays.push(ms); return setTimeoutOriginal(f, ms); });
    card.hass = card.hass;
    await card.cardUpdated;
    await wait(300);
    window.setTimeout = setTimeoutOriginal;
    expect(updates).to.equal(1);
    expect(delays).to.include(2 ** 31 - 1);
});

it("Card: history which comes late is shown without any update from HA", async () => {
    const { hass, add } = createHass<BatteryStateCard>({});
    const entityId = add("slow", "unavailable", 1);
    hass.mockFunc("callWS", () => wait(1300).then(() => ({ [entityId]: [
        { s: "95", lu: Date.parse(iso(3)) / 1000 },
        { s: "unavailable", lu: Date.parse(iso(2)) / 1000 },
    ] })));
    const card = hass.addCard("battery-state-card", { entities: [entityId], offline: {} });
    await card.cardUpdated;
    await card.updateComplete;
    expect(new CardElements(card).item(0).stateText).to.equal("Unavailable");

    await wait(1500);
    expect(new CardElements(card).item(0).stateText).to.equal("95 %");
});

it("History is requested only when it is needed", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    let requests = 0;
    hass.mockFunc("callWS", async () => { requests++; return {}; });
    const show = async (config: any) => {
        requests = 0;
        const card = hass.addCard("battery-state-entity", { entity: add("needed" + Math.random(), "85", 1), ...config });
        await card.cardUpdated;
        await card.updateComplete;
        return requests > 0;
    };

    expect(await show({ offline: {} })).to.equal(false);
    expect(await show({ secondary_info: "{attributes.last_seen}" })).to.equal(false);
    expect(await show({ offline: { after: "2d" } })).to.equal(true);
    expect(await show({ name: "Battery {last_seen}" })).to.equal(true);
    expect(await show({ secondary_info: "{computed.last_seen|replace(T, )}" })).to.equal(true);
});

it("Color of offline device: offline settings, then state color, then the default one", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({});
    const colors = { steps: [{ value: "unavailable", color: "#0000ff" }, { value: 100, color: "#00ff00" }] };
    const show = async (config: any) => {
        const card = hass.addCard("battery-state-entity", { entity: add("color" + Math.random(), "unavailable", 1), ...config });
        await card.cardUpdated;
        await card.updateComplete;
        return iconColor(card);
    };

    expect(await show({ colors, offline: { color: "#123456" } })).to.contain("#123456");
    expect(await show({ colors, offline: {} })).to.contain("#0000ff");
    expect(await show({ colors })).to.contain("#0000ff");
    expect(await show({ offline: {} })).to.contain("--state-unavailable-color");
});

it("Text with {last_seen} is colored by the real time", async () => {
    const { hass, add } = createHass<BatteryStateEntity>({ "sensor.tablet": [["85", 60]] });
    const card = hass.addCard("battery-state-entity", {
        entity: add("tablet", "85", 1),
        secondary_info: { text: "{last_seen}", steps: [{ value: "2d", color: "green" }, { color: "red" }] },
    });
    await card.cardUpdated;
    await card.updateComplete;

    expect((<HTMLElement>new EntityElements(card).secondaryInfo).style.color).to.equal("red");
});
