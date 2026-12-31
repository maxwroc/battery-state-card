import { expect } from '@esm-bundle/chai';
import { BatteryStateEntity } from "../../../src/custom-elements/battery-state-entity";
import { EntityElements, HomeAssistantMock } from "../../helpers";

it("Secondary info custom text", async () => {

    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const sensor = hass.addEntity("Motion sensor battery level", "80");
    const cardElem = hass.addCard("battery-state-entity", {
        entity: sensor.entity_id,
        secondary_info: "my info text"
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    expect(entity.secondaryInfoText).to.equal("my info text");
});

it("Secondary info charging text", async () => {
    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const sensor = hass.addEntity("Motion sensor battery level", "80", { is_charging: "true" });
    const cardElem = hass.addCard("battery-state-entity", {
        entity: sensor.entity_id,
        secondary_info: "{charging.text}",
        charging_state: {
            secondary_info_text: "Charging now",
            attribute: {
                name: "is_charging",
                value: "true"
            }
        }
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    expect(entity.secondaryInfoText).to.equal("Charging now");
});

it("Secondary info charging text with KString", async () => {
    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const sensor = hass.addEntity("Motion sensor battery level", "80", { is_charging: "true" });
    const cardElem = hass.addCard("battery-state-entity", {
        entity: sensor.entity_id,
        secondary_info: "{charging.text}",
        charging_state: {
            secondary_info_text: "Charging at {state}%",
            attribute: {
                name: "is_charging",
                value: "true"
            }
        }
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    expect(entity.secondaryInfoText).to.equal("Charging at 80%");
});

it("Secondary info other entity attribute value", async () => {
    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const flowerBattery = hass.addEntity("Flower sensor battery level", "80", {});
    const flowerEntity = hass.addEntity("Flower needs", "needs water", { sun_level: "good" }, "sensor");
    const cardElem = hass.addCard("battery-state-entity", {
        entity: flowerBattery.entity_id,
        secondary_info: "Sun level is {sensor.flower_needs.attributes.sun_level}",
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    expect(entity.secondaryInfoText).to.equal("Sun level is good");
});

it("Secondary info date value - renders relative time element", async () => {
    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const flowerBattery = hass.addEntity("Flower sensor battery level", "80", {});

    let dateStringSerialized = JSON.stringify(new Date(2022, 1, 24, 23, 45, 55));
    const dateString = dateStringSerialized.substring(1, dateStringSerialized.length - 1); // removing quotes
    flowerBattery.setLastUpdated(dateString);

    const cardElem = hass.addCard("battery-state-entity", {
        entity: flowerBattery.entity_id,
        secondary_info: "{last_updated}",
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    const relTimeElem = <HTMLElement>entity.secondaryInfo?.firstElementChild;
    expect(relTimeElem.tagName).to.equal("HA-RELATIVE-TIME");
    expect(JSON.stringify((<any>relTimeElem).datetime)).to.equal(dateStringSerialized);
});

// it("Secondary info date value - renders relative time element with text", async () => {
//     const hass = new HomeAssistantMock<BatteryStateEntity>();
//     const flowerBattery = hass.addEntity("Flower sensor battery level", "80", {});

//     const date = new Date(2022, 1, 24, 23, 45, 55);
//     let dateString = JSON.stringify(date);
//     dateString = dateString.substring(1, dateString.length - 1); // removing quotes
//     flowerBattery.setLastUpdated(dateString);

//     const cardElem = hass.addCard("battery-state-entity", {
//         entity: flowerBattery.entity_id,
//         secondary_info: "Last updated: {last_updated}",
//     });

//     await cardElem.cardUpdated;

//     const entity = new EntityElements(cardElem);
//     const relTimeElem = <HTMLElement>entity.secondaryInfo?.firstElementChild;
//     expect(relTimeElem.tagName).to.equal("HA-RELATIVE-TIME");
//     expect((<any>relTimeElem).datetime).to.equal(date);
// });
it("Secondary info color based on age", async () => {
    const hass = new HomeAssistantMock<BatteryStateEntity>();
    const sensor = hass.addEntity("Motion sensor battery level", "80");
    sensor.setLastUpdated(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());
    const cardElem = hass.addCard("battery-state-entity", {
        entity: sensor.entity_id,
        secondary_info: "{last_updated}",
        secondary_info_colors: { steps: [{ value: "5d", color: "inherit" }, { value: "10d", color: "orange" }, { color: "red" }] },
    });

    await cardElem.cardUpdated;

    const entity = new EntityElements(cardElem);
    expect((<HTMLElement>entity.secondaryInfo).style.color).to.equal("orange");
});

it("Secondary info color is refreshed as time passes", async () => {
    const realSetInterval = window.setInterval;
    const realClearInterval = window.clearInterval;
    const realNow = Date.now;
    let refresh: (() => void) | undefined;
    window.setInterval = <any>((callback: () => void, time: number) => {
        if (time !== 60000) {
            return realSetInterval(callback, time);
        }
        refresh = callback;
        return -1;
    });
    window.clearInterval = <any>((id: number) => id === -1 ? refresh = undefined : realClearInterval(id));

    try {
        const hass = new HomeAssistantMock<BatteryStateEntity>();
        const sensor = hass.addEntity("Motion sensor battery level", "80");
        sensor.setLastUpdated(new Date().toISOString());
        const cardElem = hass.addCard("battery-state-entity", {
            entity: sensor.entity_id,
            secondary_info: "{last_updated}",
            secondary_info_colors: { steps: [{ value: "1h", color: "green" }, { color: "red" }] },
        });

        await cardElem.cardUpdated;
        await cardElem.updateComplete;
        const color = () => (<HTMLElement>new EntityElements(cardElem).secondaryInfo).style.color;
        expect(color()).to.equal("green");

        Date.now = () => realNow() + 2 * 60 * 60 * 1000;
        refresh!();
        await cardElem.updateComplete;
        expect(color()).to.equal("red");

        cardElem.remove();
        expect(refresh).to.equal(undefined);
    }
    finally {
        window.setInterval = realSetInterval;
        window.clearInterval = realClearInterval;
        Date.now = realNow;
    }
});
