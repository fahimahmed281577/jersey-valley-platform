import { ALL_CONCEPT_PRODUCTS } from "@/lib/concepts";
import { getDeliveryChargeBDT } from "@/lib/delivery";

console.log("concepts:", ALL_CONCEPT_PRODUCTS.length);
console.log(
  "inside:",
  getDeliveryChargeBDT("inside_sylhet"),
  "outside:",
  getDeliveryChargeBDT("outside_sylhet"),
);
