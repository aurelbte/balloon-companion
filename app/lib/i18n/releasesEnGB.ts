import type { releases } from "../whatsNew.ts";

export const releasesEnGB = {
  "trajectory-performance": {
    title: "Smoother predicted tracks in Planning",
    text: "Each predicted track appears as soon as it is ready, while the other models and the weather data for your flight briefing pack load. When you change altitude or switch models, BC reuses compatible tracks if the weather data is still fresh. You can still refresh the weather data at any time.",
  },
  "time-format": {
    title: "Choose your time format",
    text: "In More → Settings, choose 24-hour or 12-hour (AM/PM) time to display times. In Planning, enter the time in your chosen 12-hour or 24-hour format. If you use the 12-hour format, select AM or PM. Check the equivalent time in the other format, the date, the time zone and the UTC time. The default is 24-hour time, whatever your language. Aviation times in UTC, flight durations and official PDFs stay the same.",
  },
  "english-uk": {
    title: "Balloon Companion is now available in English",
    text: "In More, open Settings, then Language and select English (UK). You can also choose your language before signing in. The change takes effect immediately and your units stay the same. In Settings → Units, you can also choose kilograms (kg) or pounds (lb) for entering and displaying masses.",
  },
  "airspaces-daily": {
    title: "Your airspace data now updates automatically",
    text: "Balloon Companion now updates airspace data for 47 countries every day. Each update is checked automatically before it becomes available. If a problem is detected before publication, the last verified version remains available. You get regular updates without having to do anything.",
  },
  "pilot-account": {
    title: "Your pilot account helps protect your flight data",
    text: "Sign in once on this device before flying. If you lose your internet connection during a flight, BC can continue recording your track locally. Your existing local data stays on this device and is only imported with your permission.",
  },
  "airspace-highlight": {
    title: "See which airspace you’ve selected",
    text: "In Planning and Flight, tap an airspace to highlight its area and outline in orange. Where airspaces overlap, use the arrows on the details panel to move between them.",
  },
  "terrain-search": {
    title: "Find your launch site in Planning",
    text: "Search for an aerodrome by name or ICAO code, or search for a town, village or other locality. Tap the star to save a favourite and pinpoint your launch site on the map.",
  },
  "weather-map": {
    title: "Choose a weather location on the map",
    text: "Search for a town, village or other locality, or select a point directly on the map. Give the location a name and find it again in your weather favourites.",
  },
  "arrival-label": {
    title: "Automatic location names in your logbook",
    text: "After a flight, your logbook can fill in an unknown launch or landing site with the name of a nearby town, village or other locality. Each site is checked separately. These locations are approximate. Your custom flight titles and previously entered locations are preserved.",
  },
  "reliable-downloads": {
    title: "More reliable downloads",
    text: "If a direct download fails, BC uses a backup server to retrieve the same version of the airspace data. If the data is incomplete, BC tries once more and keeps the last verified copy.",
  },
  "offline-airspaces": {
    title: "Previously loaded airspace remains visible offline",
    text: "In Planning and Flight, BC downloads airspace data directly for the countries you view. Areas already loaded on this device remain available offline. When you reconnect, BC can load new areas.",
  },
  "mobile-maps": {
    title: "Clearer maps on your phone",
    text: "In Planning and Flight, airspace details fit your screen in portrait and landscape. Scroll within the panel to keep the close button within reach.",
  },
  "journal-thumbnails": {
    title: "Track previews in your logbook",
    text: "Track previews load as you scroll through your flights. You can browse your logbook without waiting for every track to load.",
  },
  "europe-coverage": {
    title: "Airspace coverage in 47 countries",
    text: "Coverage now extends to 47 countries, including France, Belgium, the United Kingdom and Morocco. View airspace on the Planning or Flight map.",
  },
} satisfies Record<(typeof releases)[number]["id"], { title: string; text: string }>;
