// shadcn 4.24 vendors its class helper as the `cn` package and every
// primitive in src/components/ui imports it from there (vendor code, never
// edited — UI.md §1). App code imports it from here, as the suite always has.
export { cn } from "cn";
