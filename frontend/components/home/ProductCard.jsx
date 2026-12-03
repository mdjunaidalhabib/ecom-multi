"use client";

import React, { memo, useMemo, useState } from "react";
import Link from "next/link";
import Image from "../../components/SmartImage";
import cloudinaryLoader from "../../lib/cloudinaryLoader";
import {
  FaStar,
  FaHeart,
  FaShoppingCart,
  FaPlus,
  FaMinus,
} from "react-icons/fa";
import { useCartUtils } from "../../hooks/useCartUtils";
import { useLiveStock } from "../../hooks/useLiveStock";
import { useInView } from "../../hooks/useInView";
import useShopPath from "../../hooks/useShopPath";

const ProductCard = memo(({ product, priority = false }) => {
  const { cart, updateCart, wishlist, toggleWishlist } = useCartUtils();
  const { base } = useShopPath();
  const [failedImage, setFailedImage] = useState(null);

  const productId = product?._id;

  // ✅ lazy: only start the live-stock fetch once this card has actually
  // scrolled near the viewport, instead of every card on the page firing
  // at once on mount (priority/above-fold cards fetch immediately).
  const [cardRef, inView] = useInView({ enabled: !priority });
  const live = useLiveStock(inView ? productId : null);

  if (!productId) return null;

  // ✅ SAFE colors array — variant stock/sold overridden with live values
  // (by color name) when available, so stock displayed here is instant
  // even though `product` itself came from the 30s cached fetch.
  const colors = useMemo(() => {
    const base = Array.isArray(product?.colors) ? product.colors : [];
    if (!live?.colors) return base;
    return base.map((c) => {
      const match = live.colors.find((lc) => lc.name === c.name);
      return match ? { ...c, stock: match.stock, sold: match.sold } : c;
    });
  }, [product, live]);

  // ✅ pick default variant (first color)
  const defaultColor = colors.length > 0 ? colors[0] : null;

  // ✅ cartKey must include color to avoid stock mismatch
  const cartKey = defaultColor
    ? `${productId}|${defaultColor.name}`
    : String(productId);

  // ✅ quantity now read by cartKey
  const quantity = cart[String(cartKey)] || 0;

  const discount = product?.oldPrice
    ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
    : 0;

  const isInWishlist = wishlist.includes(String(productId));
  const totalPrice = Number(product?.price || 0) * quantity;

  const rawIsSoldOut = live?.isSoldOut ?? product?.isSoldOut;
  const isSoldOut = rawIsSoldOut === true || rawIsSoldOut === "true";

  // ✅ ✅ Total Stock (variants থাকলে যোগ করে, না থাকলে product.stock)
  const totalStock = useMemo(() => {
    if (colors.length > 0) {
      return colors.reduce((sum, v) => sum + Number(v?.stock || 0), 0);
    }
    return Number(live?.stock ?? product?.stock ?? 0);
  }, [colors, product, live]);

  // ✅ ✅ Total Sold (variants থাকলে যোগ করে, না থাকলে product.sold)
  const totalSold = useMemo(() => {
    if (colors.length > 0) {
      return colors.reduce((sum, v) => sum + Number(v?.sold || 0), 0);
    }
    return Number(live?.sold ?? product?.sold ?? 0);
  }, [colors, product, live]);

  const isOutOfStock = totalStock <= 0 || isSoldOut;

  const mainImage = useMemo(() => {
    if (defaultColor?.images?.[0]) return defaultColor.images[0];
    if (product?.image) return product.image;
    if (product?.images?.[0]) return product.images[0];
    return "/no-image.svg";
  }, [product, defaultColor]);

  // Some products in category feeds contain stale or malformed image URLs.
  // Keep the card layout intact and show the local fallback when that URL fails.
  const imageFailed = failedImage === mainImage;

  return (
    <div
      ref={cardRef}
      className="relative bg-[var(--card-bg,#fce7f3)] ring-1 ring-[var(--card-ring,transparent)] shadow-md rounded-lg hover:shadow-lg transition flex flex-col group"
    >
      <Link
        href={`${base}/products/${productId}`}
        className="relative w-full aspect-square mb-1 overflow-hidden rounded-lg"
      >
        <div className="absolute top-1 left-1 right-1 flex justify-between z-10">
          {product?.oldPrice && (
            <span className="bg-[var(--card-accent,#ef4444)] text-white px-1 py-0.5 rounded-full text-[10px] font-semibold">
              -{discount}%
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleWishlist(productId);
            }}
            className={`p-1 rounded-full shadow transition-colors ${
              isInWishlist
                ? "bg-[var(--card-accent,#ef4444)] text-white"
                : "bg-white/80 text-[var(--card-accent,#4b5563)] hover:bg-[var(--card-soft,#fee2e2)]"
            }`}
          >
            <FaHeart className="w-3 h-3" />
          </button>
        </div>

        <Image loader={cloudinaryLoader}
          src={imageFailed ? "/no-image.svg" : mainImage}
          alt={product?.name || "Product"}
          fill
          sizes="(max-width: 640px) 48vw, (max-width: 1024px) 33vw, 20vw"
          priority={priority}
          loading={priority ? "eager" : "lazy"}
          className="object-cover rounded-lg transition-transform duration-500 group-hover:scale-105"
          onError={() => {
            setFailedImage(mainImage);
          }}
        />
      </Link>

      <div className="px-2 pb-1">
        <h4 className="font-semibold text-sm sm:text-base truncate text-gray-800">
          {product?.name}
        </h4>

        {/* ✅ Stock + Sold (NOW TOTAL) */}
        <div className="flex items-center justify-between">
          <p
            className={`text-[9px] ${
              !isOutOfStock ? "text-green-600" : "text-red-500"
            }`}
          >
            {!isOutOfStock ? `In Stock (${totalStock})` : "Out of Stock"}
          </p>

          <span className="text-[9px] text-gray-500">Sold: {totalSold}</span>
        </div>

        {/* ✅ Variant + Rating same row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-0.5">
            {[...Array(5)].map((_, i) => (
              <FaStar
                key={i}
                className={`w-2.5 h-2.5 ${
                  i < (product?.rating || 0)
                    ? "text-yellow-500"
                    : "text-gray-300"
                }`}
              />
            ))}
          </div>
        </div>

        {/* ✅ Price */}
        <div className="flex items-center gap-2 mb-2">
          <p className="text-[var(--card-accent,#2563eb)] font-bold text-sm sm:text-base">
            ৳{product?.price}
          </p>
          {product?.oldPrice && (
            <p className="text-gray-400 line-through text-[10px] sm:text-xs">
              ৳{product.oldPrice}
            </p>
          )}
        </div>

        {/* ✅ Cart Button */}
        {!quantity ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();

              // ✅ add with cartKey + TOTAL STOCK limit
              updateCart(cartKey, +1, totalStock);
            }}
            disabled={isOutOfStock}
            className={`w-full px-3 py-2 rounded-lg flex items-center justify-center gap-2 text-xs font-bold transition ${
              isOutOfStock
                ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                : "bg-[var(--card-accent,#db2777)] text-white hover:bg-[var(--card-accent-hover,#be185d)]"
            }`}
          >
            <FaShoppingCart /> Add
          </button>
        ) : (
          <div>
            <div className="flex items-center justify-center gap-2 -mt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  updateCart(cartKey, -1, totalStock);
                }}
                className="p-1 bg-[var(--card-soft,#fdf2f8)] shadow-sm rounded text-[var(--card-accent,#db2777)]"
              >
                <FaMinus className="text-[7px]" />
              </button>

              <span className="text-[9px] font-bold text-gray-800">
                {quantity}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  updateCart(cartKey, +1, totalStock);
                }}
                className="p-1 bg-[var(--card-soft,#fdf2f8)] shadow-sm rounded text-[var(--card-accent,#db2777)]"
              >
                <FaPlus className="text-[7px]" />
              </button>
            </div>

            <p className="text-center text-[9px] font-bold text-[var(--card-accent,#2563eb)] mt-1">
              Total: ৳{totalPrice}
            </p>
          </div>
        )}
      </div>
    </div>
  );
});

ProductCard.displayName = "ProductCard";

export default ProductCard;
