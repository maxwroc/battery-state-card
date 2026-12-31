import { getColorForBatteryLevel, getColorForText } from "../../src/colors"

describe("Colors", () => {

    test.each([
        [0, "var(--label-badge-red)"],
        [20, "var(--label-badge-red)"],
        [21, "var(--label-badge-yellow)"],
        [55, "var(--label-badge-yellow)"],
        [56, "var(--label-badge-green)"],
        [100, "var(--label-badge-green)"],
    ])("default steps", (batteryLevel: number, expectedColor: string) => {
        const result = getColorForBatteryLevel({ entity: "", colors: undefined }, batteryLevel, false);

        expect(result).toBe(expectedColor);
    })

    test.each([
        [-5],
        [120],
    ])("default color returned when level outside of range, steps have no values and gradient turned on", (batteryLevel: number) => {
        const result = getColorForBatteryLevel({ entity: "", colors: { gradient: true, steps: [ { color: "#ff0000" }, { color: "#00ff00" } ] } }, batteryLevel, false);

        expect(result).toBe("inherit");
    })

    test.each([
        [0, "red"],
        [10, "red"],
        [11, "yellow"],
        [40, "yellow"],
        [41, "green"],
        [60, "green"],
        [100, "green"],
    ])("custom steps config", (batteryLevel: number, expectedColor: string) => {

        const colorsConfig: IColorSettings = {
            steps: [
                { value: 10, color: "red" },
                { value: 40, color: "yellow" },
                { value: 100, color: "green" }
            ]
        }
        const result = getColorForBatteryLevel({ entity: "", colors: colorsConfig }, batteryLevel, false);

        expect(result).toBe(expectedColor);
    })

    test.each([
        [0, "#ff0000"],
        [25, "#ff7f00"],
        [50, "#ffff00"],
        [75, "#7fff00"],
        [100, "#00ff00"],
    ])("gradient simple color list", (batteryLevel: number, expectedColor: string) => {
        const result = getColorForBatteryLevel({ entity: "", colors: { steps: ["#ff0000", "#ffff00", "#00ff00"], gradient: true } }, batteryLevel, false);

        expect(result).toBe(expectedColor);
    })

    test.each([
        [0, "#ff0000"],
        [10, "#ff0000"],
        [20, "#ff0000"], // color shouldn't change up to this point
        [35, "#ff7f00"], // middle point
        [50, "#ffff00"],
        [60, "#bfff00"], // middle point
        [90, "#00ff00"], // color shouldn't change from this point
        [95, "#00ff00"],
        [100, "#00ff00"],
    ])("gradient with step values", (batteryLevel: number, expectedColor: string) => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { value: 20, color: "#ff0000" },
                    { value: 50, color: "#ffff00" },
                    { value: 90, color: "#00ff00"},
                ],
                gradient: true
            }
        }

        const result = getColorForBatteryLevel(config, batteryLevel, false);

        expect(result).toBe(expectedColor);
    })

    test("disabling colors", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: []
            }
        }

        const result = getColorForBatteryLevel(config, 80, false);

        expect(result).toBe("inherit");
    })

    test.each([
        // gradient, non-percent
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, -20, "#ff0000"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 0, "#ff0000"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 75, "#ff7f00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 150, "#ffff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 200, "#7fff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 250, "#00ff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, true, 260, "#00ff00"],
        // gradient, non-percent, negative step values
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -200, "#ff0000"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -150, "#ff0000"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -125, "#ff7f00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -100, "#ffff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -75, "#7fff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, -50, "#00ff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, true, 0, "#00ff00"],
        // steps, non-percent
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, -20, "#ff0000"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 0, "#ff0000"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 75, "#ffff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 150, "#ffff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 200, "#00ff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 250, "#00ff00"],
        [[{color: "#ff0000", value: 0}, {color: "#ffff00", value: 150}, {color: "#00ff00", value: 250}], true, false, 260, "#00ff00"],
        // steps, non-percent, negative step values
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -200, "#ff0000"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -150, "#ff0000"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -125, "#ffff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -100, "#ffff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -75, "#00ff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, -50, "#00ff00"],
        [[{color: "#ff0000", value: -150}, {color: "#ffff00", value: -100}, {color: "#00ff00", value: -50}], true, false, 0, "#00ff00"],
    ])("non percentage state values and gradient", (steps: IColorSteps[], non_percent_values: boolean | undefined, gradient: boolean | undefined, value: number, expectedResult: string) => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps,
                non_percent_values,
                gradient
            }
        }

        const result = getColorForBatteryLevel(config, value, false);

        expect(result).toBe(expectedResult);
    })

    test("gradient with invalid colors - not hex format", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { color: "red" },
                    { color: "blue" }
                ],
                gradient: true
            }
        }

        const result = getColorForBatteryLevel(config, 50, false);

        expect(result).toBe("inherit");
    })

    test("gradient with only one color", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { color: "#ff0000" }
                ],
                gradient: true
            }
        }

        const result = getColorForBatteryLevel(config, 50, false);

        expect(result).toBe("inherit");
    })

    test("charging state color override", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            charging_state: {
                color: "blue"
            },
            colors: {
                steps: [
                    { value: 20, color: "red" },
                    { value: 100, color: "green" }
                ]
            }
        }

        const result = getColorForBatteryLevel(config, 50, true);

        expect(result).toBe("blue");
    })

    test("undefined battery level returns default color", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { value: 20, color: "red" },
                    { value: 100, color: "green" }
                ]
            }
        }

        const result = getColorForBatteryLevel(config, undefined, false);

        expect(result).toBe("inherit");
    })

    test("NaN battery level returns default color", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { value: 20, color: "red" },
                    { value: 100, color: "green" }
                ]
            }
        }

        const result = getColorForBatteryLevel(config, NaN, false);

        expect(result).toBe("inherit");
    })

    test("gradient with non-percent values explicit flag false", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { value: 0, color: "#ff0000" },
                    { value: 200, color: "#00ff00" }
                ],
                gradient: true,
                non_percent_values: false
            }
        }

        const result = getColorForBatteryLevel(config, 100, false);

        expect(result).toBe("#7f7f00");
    })

    test("gradient step with no values defined - color range applied", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { color: "#ff0000" },
                    { color: "#00ff00" }
                ],
                gradient: true
            }
        }

        const result = getColorForBatteryLevel(config, 50, false);

        expect(result).toBe("#7f7f00");
    })

    test("custom steps without values - default 100 applied", () => {
        const config = <IBatteryEntityConfig>{
            entity: "",
            colors: {
                steps: [
                    { color: "red" }
                ]
            }
        }

        const result = getColorForBatteryLevel(config, 50, false);

        expect(result).toBe("red");
    })

    test.each([
        ["unavailable", undefined, "blue"],
        ["unknown", undefined, "inherit"],
        ["15", 15, "red"],
        ["80", 80, "green"],
    ])("color for state (%s)", (state: string, batteryLevel: number | undefined, expectedColor: string) => {
        const colors: IColorSettings = { steps: [{ value: "unavailable", color: "blue" }, { value: 20, color: "red" }, { value: 100, color: "green" }] };

        expect(getColorForBatteryLevel({ entity: "", colors }, batteryLevel, false, state)).toBe(expectedColor);
    })

    test("only state colors, default steps for levels", () => {
        const colors: IColorSettings = { steps: [{ value: "unavailable", color: "blue" }] };

        expect(getColorForBatteryLevel({ entity: "", colors }, 10, false, "10")).toBe("var(--label-badge-red)");
    })

    test("state color together with gradient", () => {
        const colors: IColorSettings = { steps: [{ value: "unavailable", color: "blue" }, "#ff0000", "#00ff00"], gradient: true };

        expect(getColorForBatteryLevel({ entity: "", colors }, undefined, false, "unavailable")).toBe("blue");
        expect(getColorForBatteryLevel({ entity: "", colors }, 100, false, "100")).toBe("#00ff00");
    })

    test("only state colors with gradient, default steps for levels", () => {
        const colors: IColorSettings = { steps: [{ value: "unavailable", color: "blue" }], gradient: true };

        expect(getColorForBatteryLevel({ entity: "", colors }, 10, false, "10")).toBe("var(--label-badge-red)");
        expect(getColorForBatteryLevel({ entity: "", colors }, 90, false, "90")).toBe("var(--label-badge-green)");
    })

    test("empty steps still disable colors", () => {
        expect(getColorForBatteryLevel({ entity: "", colors: { steps: [] } }, 10, false, "10")).toBe("inherit");
    })
})

describe("Text colors", () => {
    const text = "Seen {last_changed|reltime()}";
    const steps = [{ value: "5d", color: "inherit" }, { value: "10d", color: "yellow" }, { color: "red" }];
    const info = (days: number) => `Seen <rt>${new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()}</rt>`;

    test.each([
        [1, undefined],
        [6, "yellow"],
        [11, "red"],
    ])("%s days", (days: number, expectedColor: string | undefined) => {
        expect(getColorForText({ text, steps }, info(days))).toBe(expectedColor);
    });

    test("last color is used for everything older", () => {
        expect(getColorForText({ text, steps: steps.slice(0, 2) }, info(11))).toBe("yellow");
    });

    test("any number of steps", () => {
        const many = Array.from({ length: 12 }, (_, i) => ({ value: `${i + 1}d`, color: `color-${i + 1}` }));
        expect(getColorForText({ text, steps: many }, info(6.5))).toBe("color-7");
        expect(getColorForText({ text, steps: many }, info(11.5))).toBe("color-12");
    });

    test("gradient", () => {
        const colors: IColorSettings = { steps: [{ value: "2d", color: "#000000" }, { value: "4d", color: "#ffffff" }], gradient: true };
        expect(getColorForText({ text, ...colors }, info(1))).toBe("#000000");
        expect(getColorForText({ text, ...colors }, info(3))).toMatch(/^#(7f|80)(7f|80)(7f|80)$/);
        expect(getColorForText({ text, ...colors }, info(5))).toBe("#ffffff");
    });

    test.each([["Kitchen"], [""], [null], ["<rt>unknown</rt>"]])("no time in the text (%s)", processedText => {
        expect(getColorForText({ text, steps }, processedText)).toBeUndefined();
    });

    test("invalid step is skipped", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        expect(getColorForText({ text, steps: [{ value: "soon", color: "blue" }, { color: "red" }] }, info(1))).toBe("red");
        warn.mockRestore();
    });

    test("the first time determines the color", () => {
        expect(getColorForText({ text, steps }, info(6) + info(11))).toBe("yellow");
        expect(getColorForText({ text, steps }, info(11) + info(6))).toBe("red");
    });

    test.each([undefined, null, text, { text }])("no color steps (%j)", config => {
        expect(getColorForText(config, info(11))).toBeUndefined();
    });
});
