// Phase 1 sports. More sports get added here (and later come from the database).
// `ready: false` means the sport is listed but its setup is not built yet.
export const SPORTS = [
  {
    slug: "table-tennis",
    name: "Table Tennis",
    tagline: "Singles · Doubles · All ages",
    gradient: "linear-gradient(135deg, #0f5c47 0%, #1f8a6b 100%)",
    ready: true,
  },
  {
    slug: "badminton",
    name: "Badminton",
    tagline: "Singles · Doubles · All ages",
    gradient: "linear-gradient(135deg, #a63d28 0%, #c4622a 100%)",
    ready: false,
  },
];

export const getSport = (slug) => SPORTS.find((s) => s.slug === slug);
