import { getRegexFromString, safeGetArray } from "../utils";
import { RichStringProcessor } from "../rich-string-processor";
import { EntityDataAccessor } from "../entity-data-accessor";
import { computeEntityName } from "./entity-name";


/**
 * Battery name getter
 * @param config Entity config
 * @returns Battery name
 */
export const getName = (config: IBatteryEntityConfig, accessor: EntityDataAccessor): string => {
    // An explicit string name is final: processed as a template, never renamed.
    if (config.name && typeof config.name === "string") {
        const proc = new RichStringProcessor(accessor);
        return proc.process(config.name);
    }

    // A structured name (or none) is resolved from the entity's registry context
    // rather than read from friendly_name, so it matches what the built-in cards
    // show. It is not a rich-string template, so it skips the processor.
    let name = computeEntityName(accessor.hass, accessor.state, config.name || undefined);

    // when we have failed to get the name we just return entity id
    if (!name) {
        return config.entity;
    }

    // assuming it is not IBulkRename
    let renameRules = <IConvert | IConvert[] | undefined>config.bulk_rename;

    let capitalizeFirstLetter = true;

    // testing if it's IBulkRename
    if (config.bulk_rename && !Array.isArray(config.bulk_rename) && (<IConvert>config.bulk_rename)?.from === undefined) {
        // we are assuming it is a IBulkRename config
        const bulkRename = <IBulkRename>config.bulk_rename;

        renameRules = bulkRename.rules;
        capitalizeFirstLetter = bulkRename.capitalize_first !== false;
    }

    name = applyRenames(name, renameRules);

    if (capitalizeFirstLetter && name !== "") {
        name = name[0].toLocaleUpperCase() + name.substring(1);
    }

    return name;
}

const applyRenames = (name: string, renameRules: IConvert | IConvert[] | undefined) => safeGetArray(renameRules).reduce((result, rule) => {
    const regex = getRegexFromString(rule.from);
    if (regex) {
        // create regexp after removing slashes
        result = result.replace(regex, rule.to || "");
    }
    else {
        result = result.replace(rule.from, rule.to || "");
    }

    return result;
}, name)