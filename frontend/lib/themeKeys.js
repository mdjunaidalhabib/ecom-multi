// থিমের key/baseLayout: "opencart" (OpenCart), "shopstart" (ShopStart), "firstcart" (FirstCart)।
//
// পুরনো নাম ("classic", "terra") ডেটাবেস migration
// (backend/migrations/renameThemeKeys.js) চালানোর আগে/ডিপ্লয়ের মাঝের সময়ে
// এখনো আসতে পারে — তাই এখানে alias দিয়ে নতুন নামে ম্যাপ করা হয়, যাতে
// ডিপ্লয় আর migration যেকোনো ক্রমে হলেও কোনো শপের থিম ভেঙে না যায়।
export const DEFAULT_THEME_KEY = "opencart";

const LEGACY_ALIASES = {
  classic: "opencart",
  terra: "shopstart",
};

const KNOWN_KEYS = ["opencart", "shopstart", "firstcart"];

export function normalizeThemeKey(key) {
  const k = LEGACY_ALIASES[key] || key;
  return KNOWN_KEYS.includes(k) ? k : DEFAULT_THEME_KEY;
}
