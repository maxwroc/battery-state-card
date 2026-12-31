import { HomeAssistantExt } from "./type-extensions";
import { isNumber, log } from "./utils";

const minute = 60 * 1000;
const day = 24 * 60 * minute;

/**
 * Entities changed within that time from the HA start may just have their old values restored
 */
const startGracePeriod = 3 * minute;

/**
 * The same value coming back after a gap shorter than this is a restart/reload, not a new report
 */
const restoreGap = 5 * minute;

/**
 * History lookups: a short one first, the long one only for entities without any report in the first one
 */
const lookupDays = [1, 30];

/**
 * How long card should wait for the history before rendering without it
 */
const lookupTimeout = 2000;

/**
 * How long to wait before trying again when history could not be retrieved
 */
const retryDelay = minute;

export interface ILastSeen {
    /**
     * Time of the last real report. Undefined if there was none in the available history
     */
    time?: number;

    /**
     * Last known state of the entity
     */
    state?: string;

    /**
     * Last known attributes, only when the level may come from them
     */
    attributes?: IMap<any>;

    /**
     * Since when the entity is unavailable (when it is)
     */
    unavailableSince?: number;
}

interface IHistoryState {
    /** State */
    s: string;
    /** Last updated (seconds) */
    lu: number;
    /** Attributes */
    a?: IMap<any>;
}

type HistoryResult = IMap<IHistoryState[]>;

interface ILookup {
    hass: HomeAssistantExt;
    entityId: string;
    deviceEntities: string[];
    resolve: (result: ILastSeen) => void;
    reject: (reason: unknown) => void;
}

export const isUnavailable = (state: string | undefined) => state === undefined || state === "unavailable" || state === "unknown";

const startTimes = new WeakMap<object, number>();

/**
 * Gets (approximate) HA start time. All the "last_changed" values are reset then so it is the oldest one.
 */
export const getStartTime = (hass: HomeAssistantExt): number => {
    let result = startTimes.get(hass.states);
    if (result === undefined) {
        result = Object.values(hass.states).reduce((min, s) => {
            const changed = Date.parse(s.last_changed);
            return changed < min ? changed : min;
        }, Infinity);
        startTimes.set(hass.states, result);
    }

    return result;
}

/**
 * Finds last real report and last known level in the entity history
 * @param history Entity states, oldest first
 * @param windowStart Start of the history window
 */
export const processHistory = (history: IHistoryState[] | undefined, windowStart: number): ILastSeen => {
    const result: ILastSeen = {};
    let lastState: string | undefined;
    let unavailableSince: number | undefined;

    (history || []).forEach(entry => {
        const time = Math.round(entry.lu * 1000);

        if (isUnavailable(entry.s)) {
            unavailableSince = unavailableSince ?? time;
            return;
        }

        const isRestored = entry.s === lastState
            && unavailableSince !== undefined
            && time - unavailableSince < restoreGap;

        // the first entry is the state at the start of the window, it's not known when it was reported
        if (time > windowStart + 1000 && !isRestored) {
            result.time = time;
        }

        result.state = lastState = entry.s;
        unavailableSince = undefined;
    });

    if (unavailableSince !== undefined) {
        result.unavailableSince = unavailableSince;
    }

    return result;
}

const max = (a: number | undefined, b: number | undefined) =>
    a === undefined ? b : b === undefined ? a : Math.max(a, b);

/**
 * Gets attributes which entity had just before it became unavailable
 */
const fetchLastAttributes = async (hass: HomeAssistantExt, entityId: string, unavailableSince: number): Promise<IMap<any> | undefined> => {
    // state at the beginning of the requested period is always returned, so a very short one is enough
    const history = await hass.callWS<HistoryResult>({
        type: "history/history_during_period",
        start_time: new Date(unavailableSince - 1000).toISOString(),
        end_time: new Date(unavailableSince).toISOString(),
        entity_ids: [entityId],
        minimal_response: false,
        no_attributes: false,
        significant_changes_only: false,
    });

    return (history[entityId] || []).filter(entry => !isUnavailable(entry.s)).pop()?.a;
}

const fetchHistory = async (hass: HomeAssistantExt, entityIds: string[], days: number): Promise<[HistoryResult, number]> => {
    const now = Date.now();
    const start = now - days * day;
    const history = await hass.callWS<HistoryResult>({
        type: "history/history_during_period",
        start_time: new Date(start).toISOString(),
        end_time: new Date(now).toISOString(),
        entity_ids: entityIds,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
    });

    return [history, start];
}

let queue: ILookup[] = [];

/**
 * Runs all the queued lookups with a single request (two if there are entities silent for longer time)
 */
const processQueue = async () => {
    let pending = queue.map(lookup => ({ ...lookup, result: <ILastSeen>{} }));
    queue = [];

    try {
        for (const days of lookupDays) {
            const ids = new Set<string>();
            pending.forEach(p => [p.entityId, ...p.deviceEntities].forEach(id => ids.add(id)));
            const [history, start] = await fetchHistory(pending[0].hass, Array.from(ids), days);

            pending.forEach(p => {
                const own = processHistory(history[p.entityId], start);
                p.result.state = own.state ?? p.result.state;
                // the first (shorter) period may start when it was unavailable already
                p.result.unavailableSince = own.unavailableSince;
                p.result.time = p.deviceEntities
                    .map(id => processHistory(history[id], start).time)
                    .reduce(max, own.time);
            });

            const isDone = (p: ILookup & { result: ILastSeen }) => p.result.time !== undefined && p.result.state !== undefined;
            pending.filter(isDone).forEach(p => p.resolve(p.result));
            pending = pending.filter(p => !isDone(p));

            if (pending.length == 0) {
                return;
            }
        }

        pending.forEach(p => p.resolve(p.result));
    }
    catch (e) {
        pending.forEach(p => p.reject(e));
    }
}

const queueLookup = (hass: HomeAssistantExt, entityId: string, deviceEntities: string[]) =>
    new Promise<ILastSeen>((resolve, reject) => {
        if (queue.length == 0) {
            setTimeout(processQueue, 0);
        }
        queue.push({ hass, entityId, deviceEntities, resolve, reject });
    });

/**
 * Lookup results. Entity gets a new "last_changed" with every HA restart, and when it becomes unavailable, so the
 * entries are valid until then.
 */
const lookups = new Map<string, { validity: string, result: Promise<ILastSeen | undefined> }>();

const lookupHistory = (hass: HomeAssistantExt, entityId: string, deviceEntities: string[], attribute?: string): Promise<ILastSeen | undefined> => {
    const state = hass.states[entityId].state;
    // other entities matter only when they are unavailable, otherwise their time is known without the history
    const validity = [entityId, ...deviceEntities.filter(id => isUnavailable(hass.states[id].state))]
        .map(id => hass.states[id].last_changed)
        .join();
    // result depends on all of these, and they may be different for every card
    const key = JSON.stringify([entityId, attribute, [...deviceEntities].sort()]);
    const cached = lookups.get(key);
    if (cached?.validity === validity) {
        return cached.result;
    }

    const addAttributes = async (lastSeen: ILastSeen): Promise<ILastSeen> => {
        // unavailable entities don't have them, and the level can be there when it is not in the state
        if (isUnavailable(state) && lastSeen.unavailableSince && (attribute || (lastSeen.state && !isNumber(lastSeen.state)))) {
            return { ...lastSeen, attributes: await fetchLastAttributes(hass, entityId, lastSeen.unavailableSince) };
        }

        return lastSeen;
    };

    const response = queueLookup(hass, entityId, deviceEntities).then(addAttributes).catch(e => {
        log(`Could not get history: ${e?.message || e}`);
        setTimeout(() => lookups.delete(key), retryDelay);
        return undefined;
    });

    // time limit is common for all the updates waiting for the same lookup, so new ones don't postpone rendering
    const timeout = new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), lookupTimeout));
    const lookup = { validity, result: Promise.race([response, timeout]) };
    response.then(() => lookup.result = response);
    lookups.set(key, lookup);

    return lookup.result;
}

/**
 * Gets the time when the device really reported something for the last time and the last known state.
 *
 * HA resets "last_changed" and "last_updated" when it starts, and some integrations restore old values,
 * so an entity of a device which is off looks like it has just been updated. In such case (and only then)
 * the real time is taken from the history. Other entities of the same device are respected as well, as
 * a battery level can stay the same for months.
 *
 * @param hass HomeAssistant object
 * @param entityId Battery entity
 * @param siblings Other entities of the same device
 * @param attribute Attribute with the battery level (if configured)
 * @returns Undefined when the data is not available (yet)
 */
export const getLastSeen = async (hass: HomeAssistantExt, entityId: string, siblings: ISiblingEntity[], attribute?: string): Promise<ILastSeen | undefined> => {
    const platform = hass.entities?.[entityId]?.platform;
    const deviceEntities = siblings
        .map(s => s.entity_id)
        // other integrations (e.g. helpers attached to the device) or available updates don't tell anything about the device
        .filter(id => hass.states[id] && hass.entities[id].platform === platform && !id.startsWith("update."));

    const trustedFrom = getStartTime(hass) + startGracePeriod;
    const liveTime = [entityId, ...deviceEntities]
        .map(id => hass.states[id])
        .filter(s => !isUnavailable(s.state))
        .map(s => Date.parse(s.last_updated))
        .filter(time => time > trustedFrom)
        .reduce<number | undefined>(max, undefined);

    const state = hass.states[entityId].state;
    if (liveTime !== undefined && !isUnavailable(state)) {
        return { time: liveTime, state };
    }

    const fromHistory = await lookupHistory(hass, entityId, deviceEntities, attribute);

    return fromHistory && { ...fromHistory, time: max(liveTime, fromHistory.time) };
}
