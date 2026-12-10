import { getName } from "../../../src/entity-fields/get-name";
import { HomeAssistantMock } from "../../helpers";
import { EntityDataAccessor } from "../../../src/entity-data-accessor";

describe("Get name", () => {
    test("returns name from the config", () => {
        const hassMock = new HomeAssistantMock(true);
        // accessor for non-existent entity - attributes will be undefined
        let name = getName({ entity: "test", name: "Entity name" }, new EntityDataAccessor(hassMock.hass, "test"));

        expect(name).toBe("Entity name");
    });

    test("returns entity id when friendly_name is missing", () => {
        const hassMock = new HomeAssistantMock(true);
        hassMock.addEntity("My entity id", "", { friendly_name: undefined }, "sensor");

        let name = getName({ entity: "sensor.my_entity_id" }, hassMock.createAccessor("sensor.my_entity_id"));

        expect(name).toBe("sensor.my_entity_id");
    });

    test("returns name from friendly_name attribute of the entity", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "My entity name" });

        let name = getName({ entity: "my_entity" }, hassMock.createAccessor(entity.entity_id));

        expect(name).toBe("My entity name");
    });

    test("returns entity id when entity doesn't have a friendly_name attribute", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: undefined });

        let name = getName({ entity: "my_entity" }, hassMock.createAccessor(entity.entity_id));

        expect(name).toBe("my_entity");
    });

    test("doesn't throw when name is empty", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "Battery" });

        let name = getName({ entity: "my_entity", bulk_rename: [{ from: "Battery", to: "" }] }, hassMock.createAccessor(entity.entity_id));

        expect(name).toBe("");
    });

    test.each(
        [
            ["Kitchen temperature battery", { from: "battery", to: "bat" }, "Kitchen temperature bat"],
            ["Kitchen temperature battery", { from: "/\\s[^\\s]+ery/", to: "" }, "Kitchen temperature"],
            ["Kitchen temperature battery", [{ from: "battery", to: "bat." }, {from: "temperature", to: "temp."}], "Kitchen temp. bat."],
        ]
    )("returns renamed entity name", (entityName: string, renameRules: IConvert | IConvert[], expectedResult: string) => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: entityName });

        let name = getName({ entity: "my_entity", bulk_rename: renameRules }, hassMock.createAccessor(entity.entity_id));

        expect(name).toBe(expectedResult);
    });

    test.each(
        [
            ["Kitchen Battery", { from: "/ Battery/", to: "" }, "Kitchen"],
            ["Kitchen Battery", { from: "/ battery/i", to: "" }, "Kitchen"],
            ["Kitchen battery temperature battery", [{ from: "/\\sbattery/ig", to: "" }], "Kitchen temperature"],
        ]
    )("regex", (entityName: string, renameRules: IConvert | IConvert[], expectedResult: string) => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: entityName });

        let name = getName({ entity: "my_entity", bulk_rename: renameRules }, hassMock.createAccessor(entity.entity_id));

        expect(name).toBe(expectedResult);
    });

    test.each([
        ["State in the name {state}%", "State in the name 45%"],
        ["KString func {state|multiply(2)}%", "KString func 90%"],
        ["KString other entity {sensor.other_entity.state}", "KString other entity CR2032"],
    ])("KString in the name", (name: string, expectedResult: string) => {
        const hassMock = new HomeAssistantMock(true);
        const mockEntity = hassMock.addEntity("My entity", "45");

        hassMock.addEntity("Other entity", "CR2032", undefined, "sensor");

        let result = getName({entity: mockEntity.entity_id, name}, hassMock.createAccessor(mockEntity.entity_id));
        expect(result).toBe(expectedResult);
    })

    test.each([
        ["Battery kitchen1", { from: "/Battery\\s?/", to: "" }, "Kitchen1"],
        ["Battery kitchen2", { rules: { from: "/Battery\\s?/", to: "" } }, "Kitchen2"],
        ["Battery kitchen3", { rules: { from: "/Battery\\s?/", to: "" }, capitalize_first: true }, "Kitchen3"],
        ["Battery kitchen4", { rules: { from: "/Battery\\s?/", to: "" }, capitalize_first: false }, "kitchen4"],
        ["battery kitchen5", { capitalize_first: false }, "battery kitchen5"],
        ["battery kitchen6", undefined, "Battery kitchen6"],
    ])("bulk rename with capitalize", (entityName: string, renameRules: IBulkRename | IConvert | IConvert[] | undefined, expectedResult: string) => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: entityName });

        let result = getName({entity: "my_entity", bulk_rename: renameRules}, hassMock.createAccessor(entity.entity_id));
        expect(result).toBe(expectedResult);
    })

    // Structured names (HA 2026.4+)

    const withEntityNameSupport = (hassMock: HomeAssistantMock<any>) => {
        (<any>hassMock.hass).config = { version: "2026.4.0" };
        hassMock.mockFunc(<any>"formatEntityName", (stateObj: any, name: any) =>
            name === undefined
                ? "Composed name"
                : `[${name.map((n: any) => n.type).join("+")}]`);
    };

    test("resolves a structured name through formatEntityName", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "My entity name" });
        withEntityNameSupport(hassMock);

        let result = getName(
            { entity: "my_entity", name: [{ type: "area" }, { type: "entity" }] },
            hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("[area+entity]");
    })

    test("uses the composed entity name when no name is configured", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "My entity name" });
        withEntityNameSupport(hassMock);

        let result = getName({ entity: "my_entity" }, hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("Composed name");
    })

    test("falls back to friendly_name for a structured name on older Home Assistant", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "My entity name" });

        let result = getName(
            { entity: "my_entity", name: [{ type: "area" }, { type: "entity" }] },
            hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("My entity name");
    })

    test("still applies bulk_rename to the composed name", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "unused" });
        withEntityNameSupport(hassMock);

        let result = getName(
            { entity: "my_entity", bulk_rename: { from: "Composed ", to: "" } },
            hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("Name");
    })

    test("applies bulk_rename to a structured name", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "unused" });
        withEntityNameSupport(hassMock);

        let result = getName(
            { entity: "my_entity", name: [{ type: "device" }, { type: "entity" }], bulk_rename: { from: "+entity", to: "" } },
            hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("[device]");
    })

    test("does not apply bulk_rename to a string name", () => {
        const hassMock = new HomeAssistantMock(true);
        const entity = hassMock.addEntity("My entity", "45", { friendly_name: "unused" });

        let result = getName(
            { entity: "my_entity", name: "kitchen Battery", bulk_rename: { from: " Battery", to: "" } },
            hassMock.createAccessor(entity.entity_id));

        expect(result).toBe("kitchen Battery");
    })
});
