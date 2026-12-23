/**
 * Your settings. This is the only file you need to edit.
 * When you update apps-script-booking, replace Code.gs and keep this file.
 */
const CONFIG = {
  business: {
    name: "Example Studio",
    address: "123 Main St, Springfield",
    phone: "(555) 010-0100",
    hours: "Mon-Fri 9 AM - 5 PM",
    mapsUrl: "", // optional: a Google Maps link for the Directions button
  },

  // The full address of review.html on your website. It must start with https://
  reviewUrl: "https://example.com/review.html",
  // Where customers go to pick another time after a decline.
  bookingUrl: "https://example.com/",

  timeZone: "America/New_York", // https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
  calendarId: "", // blank = your main Google Calendar
  ownerEmail: "", // blank = the Google account that runs this script

  appointmentMinutes: 60,
  // Optional: a different length for some services, matched by exact name.
  serviceMinutes: {
    // "Quick consultation": 30,
  },

  maxDaysAhead: 120, // later bookings are rejected
  keepDays: 60, // stored requests are deleted this many days after they arrive
  maxRequestsPerHour: 30, // for the whole site
  maxPerPhonePerHour: 3, // for one phone number
  minFillSeconds: 3, // anything submitted faster than this is treated as a bot

  // Email colors.
  colors: { accent: "#c8f04b", dark: "#15171a", page: "#f3f2ee" },
};
