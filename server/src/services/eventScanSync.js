const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

// The current day in Vietnam as UTC midnight, the form in which event dates are stored.
export function vietnamDay(now = new Date()) {
  return new Date(new Date(now.getTime() + VIETNAM_OFFSET_MS).setUTCHours(0, 0, 0, 0));
}

function buildUpdate({ datesUnread, ...event }, now) {
  const seen = { lastSeenAt: now, missedScanCount: 0, hiddenFromEvents: false };
  if (datesUnread) {
    // The event page did not open. What an earlier scan read there is better than nothing.
    const { dateLabel, status, sortDate, ...known } = event;
    return { $set: { ...known, ...seen }, $setOnInsert: { dateLabel, status } };
  }
  const update = { $set: { ...event, ...seen } };
  // Garena uses the same address for the next season: its old dates must not stay.
  if (!event.endDate) update.$unset = { startDate: 1, endDate: 1 };
  return update;
}

export async function syncScannedEvents(Event, scannedEvents, options = {}) {
  const now = options.now || new Date();
  const staleMissThreshold = options.staleMissThreshold || 2;
  const { complete = true } = options;
  const launchUrls = scannedEvents.map((event) => event.launchUrl);

  if (scannedEvents.length === 0) {
    return { total: 0, active: 0 };
  }

  const bulkOps = scannedEvents.map((event) => ({
    updateOne: { filter: { launchUrl: event.launchUrl }, update: buildUpdate(event, now), upsert: true },
  }));

  await Event.bulkWrite(bulkOps);

  const result = {
    total: scannedEvents.length,
    active: scannedEvents.filter((event) => event.status === 'Active').length,
  };
  // An event may only be missing because its article was not read.
  if (!complete) return result;

  const unseenQuery = {
    launchUrl: { $nin: launchUrls },
    hiddenFromEvents: { $ne: true },
    status: { $in: ['Active', 'Unknown'] },
  };

  await Event.updateMany(unseenQuery, {
    $inc: { missedScanCount: 1 },
    $set: { lastMissedAt: now },
  });

  await Event.updateMany(
    {
      launchUrl: { $nin: launchUrls },
      hiddenFromEvents: { $ne: true },
      missedScanCount: { $gte: staleMissThreshold },
    },
    {
      $set: { hiddenFromEvents: true },
    }
  );

  return result;
}

export async function runEventScan({ crawler, Event, now = new Date() }) {
  const events = await crawler.getEvents(now);
  const problems = [...crawler.problems, ...crawler.unread.map((url) => `Could not read ${url}`)];
  if (!events.length) problems.push('No events found: the site may have changed');

  const result = await syncScannedEvents(Event, events, { now, complete: !crawler.unread.length });
  await Event.updateMany({ endDate: { $lt: vietnamDay(now) }, status: 'Active' }, { $set: { status: 'Expired' } });
  return { ...result, problems };
}
