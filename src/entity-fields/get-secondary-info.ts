import { RichStringProcessor } from "../rich-string-processor";
import { isNumber } from "../utils";
import { EntityDataAccessor } from "../entity-data-accessor";

/**
 * Gets secondary info text
 * @param config Entity config
 * @param accessor Entity data
 * @returns Secondary info text
 */
export const getSecondaryInfo = (config: IBatteryEntityConfig, accessor: EntityDataAccessor | undefined): string => {
    const { secondary_info } = config;
    const text = typeof secondary_info === "object" ? secondary_info?.text : secondary_info;
    if (text) {
        const processor = new RichStringProcessor(accessor);

        let result = processor.process(text);

        // we convert to Date in the next step where number conversion to date is valid too
        // although in such cases we want to return the number - not a date
        if (isNumber(result)) {
            return result;
        }

        // Check if the string looks like a date before attempting to parse it
        // This prevents false positives like "Bedroom 2" being treated as dates
        // Common date patterns include: ISO dates (2022-02-07), times (10:30:00), datetimes (2022-02-07T10:30:00)
        const looksLikeDate = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}(:\d{2})?|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(result);

        if (looksLikeDate) {
            const dateVal = Date.parse(result);
            if (!isNaN(dateVal)) {
                // The RT tags will be converted to proper HA tags at the views layer
                return `<rt>${result}</rt>`;
            }
        }

        return result;
    }

    return <any>null;
}