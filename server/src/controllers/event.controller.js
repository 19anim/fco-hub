import Event from '../models/Event.js';
import FCOCrawler from '../services/fcoCrawler.js';
import { runEventScan } from '../services/eventScanSync.js';

const crawler = new FCOCrawler();

export function buildEventsQuery({ status, type }) {
  const query = {
    hiddenFromEvents: { $ne: true },
  };

  if (status) {
    query.status = status;
  }

  if (type === 'events') {
    query.isSubdomain = true;
  } else if (type === 'news') {
    query.isNewsPage = true;
  }

  return query;
}

// Get all events
export const getEvents = async (req, res) => {
  try {
    const query = buildEventsQuery(req.query);

    const events = await Event.find(query).sort({ status: 1, endDate: -1 });
    
    res.json({
      success: true,
      count: events.length,
      data: events,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching events',
      error: error.message,
    });
  }
};

// Scan and update events (manual trigger)
export const scanEvents = async (req, res) => {
  try {
    console.log('Starting event scan...');
    
    const result = await runEventScan({ crawler, Event });

    console.log(`Scan completed: ${result.total} total, ${result.active} active`);
    
    res.json({
      success: true,
      message: 'Events scan completed',
      data: result,
    });
  } catch (error) {
    console.error('Scan error:', error);
    res.status(500).json({
      success: false,
      message: 'Error scanning events',
      error: error.message,
    });
  }
};

// Get event by ID
export const getEventById = async (req, res) => {
  try {
    const event = await Event.findById(req.params.id);
    
    if (!event) {
      return res.status(404).json({
        success: false,
        message: 'Event not found',
      });
    }
    
    res.json({
      success: true,
      data: event,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching event',
      error: error.message,
    });
  }
};