#!/usr/bin/env bash
# Local HTTP verification against the running production build (no deployments).
set -u
BASE="http://localhost:3000"
UUID="11111111-1111-4111-8111-111111111111"
OUT=/tmp/qa-api
mkdir -p "$OUT"

post() { # name path json
  local name="$1" path="$2" body="$3"
  local code
  code=$(curl -s -o "$OUT/$name.json" -w "%{http_code}" -X POST "$BASE$path" \
    -H "Content-Type: application/json" --data "$body")
  echo "--- $name -> HTTP $code"
  head -c 420 "$OUT/$name.json"; echo
}

post cart_conceptual /api/cart/validate '{"deliveryZone":"inside_sylhet","items":[{"productId":"featured-home-01","size":"M","quantity":1}]}'
post cart_live_nocreds /api/cart/validate "{\"deliveryZone\":\"outside_sylhet\",\"items\":[{\"productId\":\"$UUID\",\"size\":\"M\",\"quantity\":1}]}"
post cart_mixed /api/cart/validate "{\"deliveryZone\":\"inside_sylhet\",\"items\":[{\"productId\":\"featured-home-01\",\"size\":\"M\",\"quantity\":1},{\"productId\":\"$UUID\",\"size\":\"M\",\"quantity\":1}]}"
post cart_malformed /api/cart/validate '{"items":[{"productId":"not-a-uuid","size":"M","quantity":1}]}'

post order_demo /api/orders '{"idempotencyKey":"jv-idem-http-demo-1","cartId":"c1","cartCreatedAt":1,"cartExpiresAt":9999999999999,"customer":{"customerName":"QA Tester","orderPhone":"01712345678","deliveryZone":"inside_sylhet","deliveryAddress":"House 12, Road 3, Zindabazar, Sylhet","deliveryNotes":""},"paymentMethod":"COD","items":[{"productId":"featured-home-01","slug":"concept-home-jersey-01","size":"M","quantity":1}]}'
post order_live_nocreds /api/orders "{\"idempotencyKey\":\"jv-idem-http-live-1\",\"cartId\":\"c1\",\"cartCreatedAt\":1,\"cartExpiresAt\":9999999999999,\"customer\":{\"customerName\":\"QA Tester\",\"orderPhone\":\"01712345678\",\"deliveryZone\":\"inside_sylhet\",\"deliveryAddress\":\"House 12, Road 3, Zindabazar, Sylhet\",\"deliveryNotes\":\"\"},\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"$UUID\",\"slug\":\"live\",\"size\":\"M\",\"quantity\":1}]}"
post order_mixed /api/orders "{\"idempotencyKey\":\"jv-idem-http-mixed-1\",\"cartId\":\"c1\",\"cartCreatedAt\":1,\"cartExpiresAt\":9999999999999,\"customer\":{\"customerName\":\"QA Tester\",\"orderPhone\":\"01712345678\",\"deliveryZone\":\"inside_sylhet\",\"deliveryAddress\":\"House 12, Road 3, Zindabazar, Sylhet\",\"deliveryNotes\":\"\"},\"paymentMethod\":\"COD\",\"items\":[{\"productId\":\"featured-home-01\",\"slug\":\"concept-home-jersey-01\",\"size\":\"M\",\"quantity\":1},{\"productId\":\"$UUID\",\"slug\":\"live\",\"size\":\"M\",\"quantity\":1}]}"

post track_missing /api/orders/track '{"orderNumber":"JV-261124-1001","orderPhone":"01712345678"}'
post track_bad_order /api/orders/track '{"orderNumber":"ABC","orderPhone":"01712345678"}'
post track_bad_phone /api/orders/track '{"orderNumber":"JV-261124-1002","orderPhone":"123"}'

echo "--- rate limit sequence for one Order ID"
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o "$OUT/track_$i.json" -w "%{http_code}" -X POST "$BASE/api/orders/track" \
    -H "Content-Type: application/json" \
    --data "{\"orderNumber\":\"JV-261124-2001\",\"orderPhone\":\"0171234567$i\"}")
  echo "attempt $i -> HTTP $code $(head -c 110 "$OUT/track_$i.json")"
done
