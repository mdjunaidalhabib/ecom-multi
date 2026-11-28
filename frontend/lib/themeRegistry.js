import OpenCartNavbar from "../components/navbar/Navbar";
import OpenCartFooter from "../components/home/footer";
import OpenCartHomeLayout from "../components/themes/opencart/HomeLayout";
import OpenCartProductCard from "../components/home/ProductCard";
import SharedCategoryBrowser from "../components/categories/CategoryBrowserClient";
import ShopStartNavbar from "../components/themes/shopstart/Navbar";
import ShopStartFooter from "../components/themes/shopstart/Footer";
import ShopStartHomeLayout from "../components/themes/shopstart/HomeLayout";
import ShopStartContactFab from "../components/themes/shopstart/ContactFab";
import ShopStartProductCard from "../components/themes/shopstart/ProductCard";
import FirstCartNavbar from "../components/themes/firstcart/Navbar";
import FirstCartFooter from "../components/themes/firstcart/Footer";
import FirstCartHomeLayout from "../components/themes/firstcart/HomeLayout";
import FirstCartContactFab from "../components/themes/firstcart/ContactFab";
import FirstCartProductCard from "../components/themes/firstcart/ProductCard";
import FirstCartCategoryBrowser from "../components/themes/firstcart/CategoryBrowser";
import { normalizeThemeKey, DEFAULT_THEME_KEY } from "./themeKeys";
import SharedProductDetails from "../components/product-details/ProductDetailsClient";
import ShopStartProductDetails from "../components/themes/shopstart/ProductDetails";
import FirstCartProductDetails from "../components/themes/firstcart/ProductDetails";

// Each entry is a full, independent component set for that storefront theme —
// completely different layout/markup per theme, not just recolored opencart.
// A theme key with no registered components here falls back to "opencart".
const THEMES = {
  // opencart = সুপার অ্যাডমিনের "OpenCart" থিম
  opencart: {
    Navbar: OpenCartNavbar,
    Footer: OpenCartFooter,
    HomeLayout: OpenCartHomeLayout,
    ProductCard: OpenCartProductCard,
    CategoryBrowser: SharedCategoryBrowser,
    ProductDetails: SharedProductDetails,
    mainClassName: "bg-[var(--theme-bg)]",
  },
  // shopstart = সুপার অ্যাডমিনের "ShopStart" থিম
  shopstart: {
    Navbar: ShopStartNavbar,
    Footer: ShopStartFooter,
    HomeLayout: ShopStartHomeLayout,
    ContactFab: ShopStartContactFab,
    ProductCard: ShopStartProductCard,
    CategoryBrowser: SharedCategoryBrowser,
    ProductDetails: ShopStartProductDetails,
    mainClassName: "bg-[var(--theme-bg)]",
  },
  // firstcart = সুপার অ্যাডমিনের "FirstCart" থিম
  firstcart: {
    Navbar: FirstCartNavbar,
    Footer: FirstCartFooter,
    HomeLayout: FirstCartHomeLayout,
    ContactFab: FirstCartContactFab,
    ProductCard: FirstCartProductCard,
    CategoryBrowser: FirstCartCategoryBrowser,
    ProductDetails: FirstCartProductDetails,
    mainClassName: "bg-[var(--theme-bg)]",
  },
};

export function getTheme(themeKey) {
  return THEMES[normalizeThemeKey(themeKey)] || THEMES[DEFAULT_THEME_KEY];
}
