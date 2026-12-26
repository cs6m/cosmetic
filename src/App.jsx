import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { ShopProvider, useShop } from "./context/ShopContext"
import { demoMode } from "./lib/demoMode"
import { trackStorefrontVisit } from "./lib/visitTracker"
import BottomNav from "./components/BottomNav"
import Header from "./components/Header"
import HomeScreen from "./components/HomeScreen"
import { Toast } from "./components/ui"

const AdminApp = lazy(() => import("./admin/AdminApp"))
const CartSheet = lazy(() => import("./components/CartSheet"))
const CheckoutScreen = lazy(() => import("./components/CheckoutScreen"))
const CategoriesScreen = lazy(() => import("./components/CategoriesScreen"))
const CollectionScreen = lazy(() => import("./components/CollectionScreen"))
const FilterSheet = lazy(() => import("./components/FilterSheet"))
const AccountScreen = lazy(() => import("./components/AccountScreen"))
const BrandsScreen = lazy(() => import("./components/MenuPages").then((mod) => ({ default: mod.BrandsScreen })))
const OrdersScreen = lazy(() => import("./components/MenuPages").then((mod) => ({ default: mod.OrdersScreen })))
const HelpScreen = lazy(() => import("./components/MenuPages").then((mod) => ({ default: mod.HelpScreen })))
const MenuSheet = lazy(() => import("./components/MenuSheet"))
const ProductDetail = lazy(() => import("./components/ProductDetail"))
const WishlistScreen = lazy(() => import("./components/WishlistScreen"))

function isAdminRoute() {
  return demoMode || window.location.hash.startsWith("#/admin")
}

function ScreenFallback() {
  return <div className="min-h-[60vh] bg-cream" aria-hidden="true" />
}

function LazyScreens({ view }) {
  return (
    <Suspense fallback={<ScreenFallback />}>
      {view === "shop" && <CollectionScreen />}
      {view === "categories" && <CategoriesScreen />}
      {view === "product" && <ProductDetail />}
      {view === "wishlist" && <WishlistScreen />}
      {view === "brands" && <BrandsScreen />}
      {view === "orders" && <OrdersScreen />}
      {view === "account" && <AccountScreen />}
      {view === "checkout" && <CheckoutScreen />}
      {view === "help" && <HelpScreen />}
    </Suspense>
  )
}

function Shell() {
  const shop = useShop()
  const scroller = useRef(null)
  const screenKey = shop.view + (shop.view === "product" ? shop.activeProduct?.id || "" : "")
  const [firstScreenKey] = useState(screenKey)

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
  }, [shop.view, shop.activeProduct?.id, shop.navTick])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return
      shop.setCartOpen(false)
      shop.setMenuOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [shop])

  useEffect(() => {
    document.documentElement.lang = shop.language === "ar" ? "ar" : "en"
    document.documentElement.dir = shop.language === "ar" ? "rtl" : "ltr"
  }, [shop.language])

  const animateScreen = screenKey !== firstScreenKey

  return (
    <div className="min-h-dvh bg-[radial-gradient(circle_at_top,#fbf6f0,#e6d8cb)] sm:flex sm:items-center sm:justify-center sm:py-6">
      <div
        dir={shop.language === "ar" ? "rtl" : "ltr"}
        lang={shop.language}
        className={`relative mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-cream sm:h-[min(940px,calc(100dvh-3rem))] sm:rounded-[32px] sm:shadow-[0_30px_80px_rgba(74,50,40,0.18)] sm:ring-1 sm:ring-white/80 ${shop.language === "ar" ? "font-arabic" : ""}`}
      >
        <Header />
        <main ref={scroller} className="app-scroll min-h-0 flex-1 overflow-y-auto">
          <div
            key={screenKey}
            className={animateScreen ? "screen-in" : undefined}
          >
            {shop.view === "home" && <HomeScreen />}
            {shop.view !== "home" && <LazyScreens view={shop.view} />}
          </div>
        </main>
        <BottomNav />
        <Suspense fallback={null}>
          {shop.cartOpen && <CartSheet />}
          {shop.menuOpen && <MenuSheet />}
          {shop.filtersOpen && <FilterSheet />}
        </Suspense>
        <Toast message={shop.toast} />
      </div>
    </div>
  )
}

export default function App() {
  const [admin, setAdmin] = useState(isAdminRoute)

  useEffect(() => {
    const sync = () => setAdmin(isAdminRoute())
    window.addEventListener("hashchange", sync)
    return () => window.removeEventListener("hashchange", sync)
  }, [])

  useEffect(() => {
    if (admin) return undefined
    const page = () => {
      const hash = window.location.hash || "#/"
      if (hash.startsWith("#/admin")) return ""
      return `${window.location.pathname}${hash}`
    }
    const run = () => {
      const path = page()
      if (path) trackStorefrontVisit(path)
    }
    run()
    window.addEventListener("hashchange", run)
    return () => window.removeEventListener("hashchange", run)
  }, [admin])

  if (admin) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-[#100e0c]" />}>
        <AdminApp />
      </Suspense>
    )
  }

  return (
    <ShopProvider>
      <Shell />
    </ShopProvider>
  )
}
