// 🖼️ صور صفحة /prices: WebP صغيرة (≤ 40KB) + blur صغير جدا، متولدة من public/products و public/brand
// The /prices images: small WebP (≤ 40 KB) + a tiny blur, generated from public/products and public/brand
export type PriceImage = { src: string; width: number; height: number; blur: string };
export const PRICE_IMAGES: Record<string, PriceImage> = {
  "quarter": {
    "src": "/prices/quarter.webp",
    "width": 400,
    "height": 400,
    "blur": "data:image/webp;base64,UklGRnIAAABXRUJQVlA4IGYAAADwAQCdASoMAAwAA4BaJbACdAD0jehQ24AA/vG8qz41bNPVcXiMUN90nI9JNIe1mK0jLjW203n6hKKmSeXbnz0EfWASKSOtkfInqD7l9E3XZex2rWs/4/JmX48vi7rSerS1ejQcAAA="
  },
  "half": {
    "src": "/prices/half.webp",
    "width": 400,
    "height": 400,
    "blur": "data:image/webp;base64,UklGRmQAAABXRUJQVlA4IFgAAAAQAgCdASoMAAwAA4BaJbAC7AERH0CZ0ikwAP70tQSeHB/kyopDFOcVHmitMQFSOLyZpfzIWqR8EyriWbayDyCF6FzmCuHDBA9t6ppl7V/qmx0i7/FKgAAA"
  },
  "kilo": {
    "src": "/prices/kilo.webp",
    "width": 400,
    "height": 692,
    "blur": "data:image/webp;base64,UklGRo4AAABXRUJQVlA4IIIAAAAwBACdASoMABUAPu1iqU2ppaOiMAgBMB2JbACdL1yB0catdNKLhq5TaZgA/uzXiILs1KFWbz8jTU2VIHc8/7c9A0WPnu+tMBFIPcEHPNoMdEXxZv3Wq9w6I+QshLkzoT0O8OK5t/mbpvwXQPXF8vnqgtip2Dsb4plIHpKOr89hGAAA"
  },
  "2kg": {
    "src": "/prices/2kg.webp",
    "width": 400,
    "height": 400,
    "blur": "data:image/webp;base64,UklGRkgAAABXRUJQVlA4IDwAAADQAQCdASoMAAwAA4BaJZQAAtz3gLYvjAD++JObUnjJ94STsAOtkHciE48MbY3SI+hC9l/UdJ3Fe/gAAAA="
  },
  "3kg": {
    "src": "/prices/3kg.webp",
    "width": 400,
    "height": 400,
    "blur": "data:image/webp;base64,UklGRkoAAABXRUJQVlA4ID4AAADwAQCdASoMAAwAA4BaJYwAAu18cSHrIAAA/vig79RTTwkYjdKAwySpGhdn8MuyS87K2Bb3Qp7cp+F4zwAAAA=="
  },
  "logo": {
    "src": "/prices/logo.webp",
    "width": 219,
    "height": 219,
    "blur": "data:image/webp;base64,UklGRugAAABXRUJQVlA4WAoAAAAQAAAACwAACwAAQUxQSEcAAAABP0AmYBn1TQINJHKKiJCzU8CmEYA4BAuEHQtMOKAzEwb6CID2/CcVEdH/OQj17CmUlxkH5AVtw/HB8/fPgjYgl5cZQz17CgBWUDggegAAANACAJ0BKgwADAADgFoljALsMEdIirbADSbHjAIeUAAA+84vxa+0UkHuD054fsqXpaTG+QF/+hV2SUE4Ju3/1yMV8uhxt9uPWK5NMt17+Jpgz/qrnEBf8gmCnHjHks30hsbPl5g8g5vMwSq7vxBmqeX80LhtAS6+AAAA"
  }
};
