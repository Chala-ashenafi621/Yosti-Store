import type { Category } from "@/types/product";

import { poolImage } from "./productImages";

export const categories: Category[] = [
  {
    id: "electronics",
    name: "Electronics",
    description: "Phones, audio & smart devices",
    image: poolImage("electronics", 0),
  },
  {
    id: "fashion",
    name: "Fashion & Clothing",
    description: "Everyday and occasion wear",
    image: poolImage("fashion", 0),
  },
  {
    id: "shoes",
    name: "Shoes",
    description: "Sneakers, boots and more",
    image: poolImage("shoes", 0),
  },
  {
    id: "watches",
    name: "Watches & Accessories",
    description: "Timepieces and finishing touches",
    image: poolImage("watches", 0),
  },
  {
    id: "home",
    name: "Home & Living",
    description: "Comfort for every room",
    image: poolImage("home", 0),
  },
  {
    id: "beauty",
    name: "Beauty & Personal Care",
    description: "Skincare, hair & fragrance",
    image: poolImage("beauty", 0),
  },
  {
    id: "sports",
    name: "Sports & Fitness",
    description: "Train harder, recover better",
    image: poolImage("sports", 0),
  },
  {
    id: "gaming",
    name: "Gaming",
    description: "Consoles, gear & accessories",
    image: poolImage("gaming", 0),
  },
  {
    id: "books",
    name: "Books & Stationery",
    description: "Read, write and plan",
    image: poolImage("books", 0),
  },
  {
    id: "bags",
    name: "Bags & Luggage",
    description: "Carry everything, everywhere",
    image: poolImage("bags", 0),
  },
];

export const categoryById = (id: string) => categories.find((c) => c.id === id);
export const isValidCategory = (id: string): id is Category["id"] =>
  categories.some((c) => c.id === id);
