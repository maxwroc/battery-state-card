import { RichStringProcessor } from "../rich-string-processor";
import { HomeAssistantExt } from "../type-extensions";
import { isNumber, log, toNumber } from "../utils";
import { EntityDataAccessor } from "../entity-data-accessor";
import { ILastSeen } from "../last-seen";

/**
 * Some sensor may produce string value like "45%". This regex is meant to parse such values.
 */
const stringValuePattern = /\b([0-9]{1,3})\s?%/;


/**
 * HA formatted state pattern
 */
const formattedStatePattern = /(-?[0-9,.]+)\s?(.*)/;

/**
 * Gets battery level/state
 * @param config Entity config
 * @param hass HomeAssistant state object
 * @param accessor Entity data
 * @param lastKnown State and attributes to use instead of the current one (when device is offline)
 * @returns Battery level
 */
export const getBatteryLevel = (config: IBatteryEntityConfig, hass: HomeAssistantExt, accessor: EntityDataAccessor | undefined, lastKnown?: ILastSeen): IBatteryState => {
    const UnknownLevel = hass?.localize("state.default.unknown") || "Unknown";
    let state: string;
    let unit: string | undefined;

    const stringProcessor = new RichStringProcessor(accessor);

    if (config.value_override !== undefined) {
        const processedValue = stringProcessor.process(config.value_override.toString());
        const mappedValue = config.state_map?.find(mapping => mapping.from === processedValue);
        const value = mappedValue ? mappedValue.to.toString() : processedValue;
        const display = mappedValue?.display !== undefined
            ? stringProcessor.process(mappedValue.display)
            : undefined;
        return {
            state: display || value,
            level: isNumber(value) ? toNumber(value) : undefined,
            unit: getUnit(value, display, undefined, config, hass),
        }
    }

    if (!accessor?.state) {
        return {
            state: UnknownLevel
        };
    }

    const attributes = { ...accessor.attributes, ...lastKnown?.attributes };
    const entityState = lastKnown?.state === undefined ? accessor.state : { ...accessor.state, state: lastKnown.state, attributes };
    const rawStateValue = entityState.state;

    if (config.attribute) {
        state = attributes[config.attribute]?.toString();
        if (state == undefined) {
            log(`Attribute "${config.attribute}" doesn't exist on "${config.entity}" entity`);
            state = UnknownLevel;
        }
    }
    else {
        const candidates: (string | number | null | undefined)[] = [
            config.non_battery_entity ? null: attributes.battery_level,
            config.non_battery_entity ? null: attributes.battery,
            rawStateValue
        ];

        state = candidates.find(val => isNumber(val))?.toString() ||
                candidates.find(val => val !== null && val !== undefined)?.toString() ||
                UnknownLevel;
    }

    let displayValue: string | undefined;

    // check if we should convert value eg. for binary sensors
    if (config.state_map) {
        const convertedVal = config.state_map.find(s => s.from === state);
        if (convertedVal === undefined) {
            if (!isNumber(state)) {
                log(`Missing option for '${state}' in 'state_map.'`);
            }
        }
        else {
            state = convertedVal.to.toString();
            if (convertedVal.display !== undefined) {
                displayValue = stringProcessor.process(convertedVal.display);
            }
        }
    }

    // trying to extract value from string e.g. "34 %"
    if (!isNumber(state)) {
        const match = stringValuePattern.exec(state);
        if (match != null) {
            state = match[1];
        }
    }

    if (isNumber(state)) {
        if (config.multiplier) {
            state = (config.multiplier * toNumber(state)).toString();
        }

        if (typeof config.round === "number") {
            state = parseFloat(state).toFixed(config.round).toString();
        }
    }
    else {
        // capitalize first letter
        state = state.charAt(0).toUpperCase() + state.slice(1);
    }

    // check if HA should format the value
    if (config.default_state_formatting !== false && !displayValue && state === rawStateValue && hass) {
        const formattedState = hass.formatEntityState(entityState);

        const matches = formattedState.match(formattedStatePattern);
        if (matches != null) {
            state = matches[1];
            unit = matches[2] || unit;
        }
    }

    return {
        state: displayValue || state,
        level: isNumber(state) ? toNumber(state) : undefined,
        unit: getUnit(state, displayValue, unit, config, hass),
    };
}

const getUnit = (state: string, displayValue: string | undefined, unit: string | undefined, config: IBatteryEntityConfig, hass?: HomeAssistantExt): string | undefined => {
    if (config.unit) {
        // config unit override
        unit = config.unit
    }
    else {
        // default unit
        unit = unit || hass?.states[config.entity]?.attributes["unit_of_measurement"] || "%"
    }

    if (!isNumber(state) || (displayValue && !isNumber(displayValue))) {
        // for non numeric states unit should not be rendered
        unit = undefined;
    }

    return unit;
}

interface IBatteryState {
    /**
     * Battery level
     */
    level?: number;

    /**
     * Battery state to display
     */
    state: string;

    /**
     * Unit override
     */
    unit?: string
}