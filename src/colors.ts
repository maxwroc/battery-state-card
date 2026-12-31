import { isNumber, log, parseRelativeTime, safeGetConfigArrayOfObjects } from "./utils";

/**
 * Gets icon color
 * @param config Entity config
 * @param batteryLevel Battery level/state
 * @param isCharging Whether battery is in charging mode
 * @param entityState Current state of the entity
 * @returns Icon color
 */
 export const getColorForBatteryLevel = (config: IBatteryEntityConfig, batteryLevel: number | undefined, isCharging: boolean, entityState?: string): string => {

    if (isCharging && config.charging_state?.color) {
        return config.charging_state.color;
    }

    const stateColor = entityState !== undefined && getColorForState(config, entityState);
    if (stateColor) {
        return stateColor;
    }

    if (batteryLevel === undefined || isNaN(batteryLevel)) {
        return defaultColor;
    }

    const allSteps = safeGetConfigArrayOfObjects(config.colors?.steps, "color");
    const levelSteps = allSteps.filter(isLevelStep);
    // default steps are used as well when there are only colors for states
    if ((!config.colors?.steps && !config.colors?.gradient) || (allSteps.length > 0 && levelSteps.length == 0)) {
        // without settings as gradient is not possible with the default colors
        return getColorFromSteps(defaultColorSteps, batteryLevel, 100);
    }

    return getColorFromSteps(levelSteps, batteryLevel, 100, config.colors);
}

/**
 * Gets color configured for the given state (e.g. "unavailable")
 */
export const getColorForState = (config: IBatteryEntityConfig, entityState: string): string | undefined =>
    safeGetConfigArrayOfObjects(config.colors?.steps, "color").find(s => isStateStep(s) && s.value === entityState)?.color;

/**
 * Whether it is a color for the given state (e.g. "unavailable") and not for the battery level
 */
const isStateStep = (step: IColorSteps): boolean => typeof step.value === "string" && !isNumber(step.value);

const isLevelStep = (step: IColorSteps): step is INumericColorStep => !isStateStep(step);

/**
 * Whether it is a text with the color steps
 */
export const hasColorSteps = (config: string | IColorText | null | undefined): config is IColorText & { steps: IColorSettings["steps"] } =>
    typeof config === "object" && !!config?.steps;

/**
 * Gets color for the text based on the age of the time shown in it
 * @param config Text setting, color steps are the same as for battery levels but their values are ages e.g. "5d"
 * @param processedText Text to show, dates have to be wrapped with RT tags (the first one is used)
 * @returns Color or undefined when the default one should be used
 */
export const getColorForText = (config: string | IColorText | null | undefined, processedText: string | null | undefined): string | undefined => {
    if (!hasColorSteps(config)) {
        return undefined;
    }

    const date = processedText?.match(/<rt>([^<]+)<\/rt>/)?.[1];
    const age = Date.now() - Date.parse(date || "");
    if (isNaN(age)) {
        return undefined;
    }

    const ageSteps = safeGetConfigArrayOfObjects(config.steps, "color")
        .map(s => ({ ...s, value: s.value === undefined ? undefined : parseRelativeTime(String(s.value)) ?? NaN }))
        .filter(s => {
            const isValid = s.value === undefined || !isNaN(s.value);
            !isValid && log("Invalid age in the color step, expected e.g. '12h' or '5d'");
            return isValid;
        });

    const color = getColorFromSteps(ageSteps, age, Infinity, config);

    // the text may have its own default color, e.g. secondary info would get the color of the name
    return color === defaultColor ? undefined : color;
}

/**
 * Color step with numeric value
 */
interface INumericColorStep extends IColorSteps {
    value?: number;
}

/**
 * Gets color for the given value
 * @param steps Color steps
 * @param value Value (e.g. battery level or age)
 * @param defaultStepValue Value for the steps which don't have it
 * @param settings Color settings
 */
const getColorFromSteps = (steps: INumericColorStep[], value: number, defaultStepValue: number, settings?: Omit<IColorSettings, "steps">): string => {
    if (settings?.gradient) {
        return getGradientColors(steps, value, settings.non_percent_values);
    }

    // making sure the value is always set
    const thresholds = steps.map(s => ({ ...s, value: s.value === undefined ? defaultStepValue : s.value }));

    return thresholds.find(th => value <= th.value)?.color || lastObject(thresholds)?.color || defaultColor;
}

/**
 * Gets color for given battery level (smooth transition between step colors)
 * @param config Color steps
 * @param level Battery level
 * @returns Hex HTML color
 */
const getGradientColors = (config: INumericColorStep[], level: number, nonPercentValues?: boolean): string => {

    let colorList = config.map(s => s.color);
    if (!isColorGradientValid(colorList)) {
        log("For gradient colors you need to use hex HTML colors. E.g. '#FF00FF'", "error");
        return defaultColor;
    }

    if (colorList.length < 2) {
        log("For gradient colors you need to specify at least two steps/colors", "error");
        return defaultColor;
    }

    // if values were used we should respect them and calculate gradient between them
    if (config.every(s => s.value != undefined)) {

        const first = config[0];
        if (level <= first.value!) {
            return first.color;
        }

        const last = lastObject(config);
        if (level >= last.value!) {
            return last.color;
        }

        const index = config.findIndex(s => level <= s.value!);
        if (index != -1) {
            colorList = [ config[index - 1].color, config[index].color ];
            // calculate percentage
            level = (level - config[index - 1].value!) * 100 / (config[index].value! - config[index - 1].value!);
        }
        // checking whether we should convert the level to the percentage
        else if ((nonPercentValues == undefined && config.some(s => s.value! < 0 || s.value! > 100)) || nonPercentValues === true) {
            level = convertToPercentage(config, level);
        }
    }
    else if (level < 0 || level > 100) {
        log("Entity state value seems to be outside of 0-100 range and color step values are not defined");
        return defaultColor;
    }

    return getColorInterpolationForPercentage(colorList, level);
}

/**
 * Default color (inherited color)
 */
const defaultColor = "inherit";

/**
 * Default step values
 */
const defaultColorSteps: INumericColorStep[] = [{ value: 20, color: "var(--label-badge-red)" }, { value: 55, color: "var(--label-badge-yellow)" }, { value: 100, color: "var(--label-badge-green)" }];

/**
 * HTML color pattern
 */
 const htmlColorPattern = /^#[A-Fa-f0-9]{6}$/;

/**
 * Converts HTML hex color to RGB values
 *
 * @param color Color to convert
 */
 const convertHexColorToRGB = (color: string) => {
    color = color.replace("#", "");
    return {
        r: parseInt(color.substr(0, 2), 16),
        g: parseInt(color.substr(2, 2), 16),
        b: parseInt(color.substr(4, 2), 16),
    }
};

/**
 * Gets color interpolation for given color range and percentage
 *
 * @param colors HTML hex color values
 * @param pct Percent
 */
const getColorInterpolationForPercentage = function (colors: string[], pct: number): string {
    // convert from 0-100 to 0-1 range
    pct = pct / 100;

    const percentColors = colors.map((color, index) => {
        return {
            pct: (1 / (colors.length - 1)) * index,
            color: convertHexColorToRGB(color)
        }
    });

    let colorBucket = 1
    for (colorBucket = 1; colorBucket < percentColors.length - 1; colorBucket++) {
        if (pct < percentColors[colorBucket].pct) {
            break;
        }
    }

    const lower = percentColors[colorBucket - 1];
    const upper = percentColors[colorBucket];
    const range = upper.pct - lower.pct;
    const rangePct = (pct - lower.pct) / range;
    const pctLower = 1 - rangePct;
    const pctUpper = rangePct;
    const color = {
        r: Math.floor(lower.color.r * pctLower + upper.color.r * pctUpper),
        g: Math.floor(lower.color.g * pctLower + upper.color.g * pctUpper),
        b: Math.floor(lower.color.b * pctLower + upper.color.b * pctUpper)
    };
    return "#" + [color.r, color.g, color.b].map(i => i.toString(16).padStart(2, "0")).join("") ;
};

/**
 * Tests whether given color gradient elements are valid
 * @param gradientColors Gradient color steps
 * @returns Whether the given collection is valid
 */
 const isColorGradientValid = (gradientColors: string[]) => {
    if (gradientColors.length < 2) {
        log("Value for 'color_gradient' should be an array with at least 2 colors.");
        return false;
    }

    for (const color of gradientColors) {
        if (!htmlColorPattern.test(color)) {
            log(`Color '${color}' is not valid. Please provide valid HTML hex color in #XXXXXX format.`);
            return false;
        }
    }

    return true;
}

/**
 * Convert given value to percentage (position between min/max step value)
 * @param colorSteps Configured steps
 * @param value Value to convert
 * @returns Percentage
 */
const convertToPercentage = (colorSteps: INumericColorStep[], value: number) => {
    const values = colorSteps.map((s, i) => s.value === undefined ? i : s.value).sort((a, b) => a - b);

    const range = values[values.length - 1] - values[0];
    const valueAdjusted = value - values[0];

    return Math.round(valueAdjusted / range * 100);
}

/**
 * Returns last object in the collection or default
 * @param collection Array of objects
 * @returns Last object in the collection or default
 */
const lastObject = <T>(collection: T[]): T => collection && collection.length > 0 ? collection[collection.length - 1] : <T>{};