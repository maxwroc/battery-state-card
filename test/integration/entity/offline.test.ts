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
