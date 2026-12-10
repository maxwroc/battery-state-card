import { log } from "./utils";
import { EntityDataAccessor } from "./entity-data-accessor";

/**
 * Class for processing keyword strings
 */
 export class RichStringProcessor {

    constructor(private accessor: EntityDataAccessor | undefined) {
    }

    /**
     * Replaces keywords in given string with the data
     */
    process(text: string): string {
        if (!text) {
            return "";
        }

        return text.replace(/\{([^\}]+)\}/g, (matchWithBraces, keyword) => this.replaceKeyword(keyword, ""));
    }

    /**
     * Converts keyword in the final value
     */
    private replaceKeyword(keyword: string, defaultValue: string): string {
        const processingDetails = keyword.split("|");
        const dataSource = processingDetails.shift();

        const value = this.getValue(dataSource);

        if (value === undefined) {
            return defaultValue;
        }

        if (processingDetails.length === 0) {
            return value;
        }

        const result = applyKStringProcessors(value, processingDetails);

        return result === undefined ? defaultValue : result;
    }

    private getValue(dataSource: string | undefined): string | undefined {

        if (dataSource === undefined) {
            return dataSource;
        }

        if (this.accessor) {
            let data = this.accessor.resolve(dataSource);
            if (typeof data == "object") {
                data = JSON.stringify(data);
            }
            return data === undefined ? undefined : data.toString();
        }

        return undefined;
    }
}

const commandPattern = /(?<func>[a-z]+)\((?<params>[^\)]*)\)/;

const availableProcessors: IMap<IProcessorCtor> = {
    "replace": (params) => {
        const separatorIndex = params.indexOf(",");
        if (separatorIndex == -1) {
            log("'replace' function requires two params");
            return undefined;
        }
        const replaceDataChunks = [params.substring(0, separatorIndex), params.substring(separatorIndex + 1)];

        return val => {
            return val.replace(replaceDataChunks[0], replaceDataChunks[1])
        };
    },
    "round": (params) => {
        let decimalPlaces = parseInt(params);
        if (isNaN(decimalPlaces)) {
            decimalPlaces = 0;
        }

        return val => parseFloat(val).toFixed(decimalPlaces);
    },
    "multiply": (params) => {
        if (params === "") {
            log("[KString]multiply function is missing parameter");
            return val => val;
        }

        const multiplier = Number(params);

        return val => isNaN(multiplier) ? val : (Number(val) * multiplier).toString();
    },
    "greaterthan": (params) => {
        const chunks = params.split(",");
        if (chunks.length != 2 && chunks.length != 3) {
            log("[KString]greaterthan function requires two or three parameters");
            return val => val;
        }

        const compareTo = Number(chunks[0]);
        return val =>  Number(val) > compareTo ? chunks[1] : chunks[2] ?? val;
    },
    "lessthan": (params) => {
        const chunks = params.split(",");
        if (chunks.length != 2 && chunks.length != 3) {
            log("[KString]lessthan function requires two or three parameters");
            return val => val;
        }

        const compareTo = Number(chunks[0]);
        return val =>  Number(val) < compareTo ? chunks[1] : chunks[2] ?? val;
    },
    "between": (params) => {
        const chunks = params.split(",");
        if (chunks.length != 3 && chunks.length != 4) {
            log("[KString]between function requires three or four parameters");
            return val => val;
        }

        const compareLower = Number(chunks[0]);
        const compareGreater = Number(chunks[1]);
        return val => {
            const numericVal = Number(val);
            return compareLower <= numericVal && compareGreater >= numericVal ? chunks[2] : chunks[3] ?? val;
        }
    },
    "thresholds": (params) => {
        const thresholds = params.split(",").map(v => Number(v));

        return val => {
            const numericVal = Number(val);
            const result = thresholds.findIndex(v => numericVal < v);

            if (result == -1) {
                // looks like the value is higher than the last threshold
                return "100";
            }

            return Math.round(100 / thresholds.length * result).toString();
        }
    },
    "abs": () =>
        val => Math.abs(Number(val)).toString(),
    "equals": (params) => {
        const chunks = params.split(",");
        if (chunks.length != 2 && chunks.length != 3) {
            log("[KString]equals function requires two or three parameters");
            return val => val;
        }

        return val =>  val == chunks[0] ? chunks[1] : chunks[2] ?? val;
    },
    "add": (params) => {
        if (params === "") {
            log("[KString]add function is missing parameter");
            return val => val;
        }

        const addend = Number(params);

        return val => isNaN(addend) ? val : (Number(val) + addend).toString();
    },
    "reltime": () => {
        return val => {
            const unixTime = Date.parse(val);
            if (isNaN(unixTime)) {
                log("[KString]value isn't a valid date: " + val);
                return val;
            }

            // The RT tags will be converted to proper HA tags at the views layer
            return `<rt>${val}</rt>`
        };
    }
}

/**
 * Applies pipe processors to a value string.
 * Reuses the same processors available in KString expressions.
 */
export const applyKStringProcessors = (value: string, pipes: string[]): string => {
    const processors = pipes.map(command => {
        const match = commandPattern.exec(command);
        if (!match || !match.groups || !availableProcessors[match.groups.func]) {
            return undefined;
        }
        return availableProcessors[match.groups.func](match.groups.params);
    });

    const result = processors.filter(p => p !== undefined).reduce((res, proc) => proc!(res), value);
    return result === undefined ? "" : result;
}

interface IProcessor {
    (val: string): string;
}

interface IProcessorCtor {
    (params: string): IProcessor | undefined
}
