export const entries = [
  { id: "points", icon: "check", promise: "welcome.featurePoints", destination: "/" },
  { id: "slides", icon: "slides", promise: "welcome.featureSlides", destination: "/" },
  { id: "phone", icon: "phone", promise: "welcome.featurePhone", destination: "/" },
  { id: "buddy", icon: "ask", promise: "welcome.featureBuddy", destination: "openOkFilow" },
  { id: "board", icon: "board", promise: "welcome.featureWhiteboard", destination: "openWhiteboard" },
  { id: "dictation", icon: "mic", promise: "welcome.featureDictation", destination: "/settings/local" },
  { id: "daily", icon: "calendar", promise: "welcome.featureDaily", destination: "/day-by-day" },
  { id: "settings", icon: "settings", promise: "home.settings.promise", destination: "/settings" },
  { id: "help", icon: "play", promise: "home.help.promise", destination: "/tour" },
] as const;

export type HomeEntry = typeof entries[number];
