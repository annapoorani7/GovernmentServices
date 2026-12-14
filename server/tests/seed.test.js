import test from "node:test";
import assert from "node:assert/strict";

import { seedDatabase } from "../scripts/seed.js";

const seedData = {
  Identity: [{ name: "Identity Service" }, { name: "Second Identity Service" }],
  Travel: [{ name: "Travel Service" }],
};

const createModels = ({ serviceCount = 0, categoryCount = 0 } = {}) => {
  const calls = [];
  let nextCategoryId = 0;
  const categoryModel = {
    async countDocuments() {
      calls.push("count categories");
      return categoryCount;
    },
    async deleteMany() {
      calls.push("delete categories");
    },
    async create(category) {
      calls.push(`create category ${category.name}`);
      return { ...category, _id: `category-${++nextCategoryId}` };
    },
  };
  const serviceModel = {
    inserted: [],
    async countDocuments() {
      calls.push("count services");
      return serviceCount;
    },
    async deleteMany() {
      calls.push("delete services");
    },
    async insertMany(services) {
      calls.push("insert services");
      this.inserted.push(...services);
    },
  };

  return { calls, categoryModel, serviceModel };
};

const seedWithModels = ({ args = [], serviceCount = 0, categoryCount = 0 } = {}) => {
  const models = createModels({ serviceCount, categoryCount });
  const result = seedDatabase({
    args,
    categoryModel: models.categoryModel,
    serviceModel: models.serviceModel,
    seedData,
    guidance: {},
  });
  return { ...models, result };
};

test("seeds an empty database without requiring --force", async () => {
  const { calls, categoryModel, serviceModel, result } = seedWithModels();

  assert.deepEqual(await result, { categories: 2, totalServices: 3 });
  assert.deepEqual(calls.slice(0, 4), [
    "count services",
    "count categories",
    "delete services",
    "delete categories",
  ]);
  assert.equal(serviceModel.inserted.length, 3);
  assert.equal(serviceModel.inserted[0].category, "category-1");
  assert.equal(serviceModel.inserted[2].category, "category-2");
});

test("aborts before deleting when either collection already contains records", async (t) => {
  for (const existingRecords of [
    { serviceCount: 1, categoryCount: 0 },
    { serviceCount: 0, categoryCount: 1 },
  ]) {
    await t.test(JSON.stringify(existingRecords), async () => {
      const { calls, result } = seedWithModels(existingRecords);

      await assert.rejects(result, /contains .*Use --force to replace existing data/);
      assert.deepEqual(calls, ["count services", "count categories"]);
    });
  }
});

test("replaces existing records only when --force is supplied", async () => {
  const { calls, serviceModel, result } = seedWithModels({
    args: ["--force"],
    serviceCount: 4,
    categoryCount: 2,
  });

  assert.deepEqual(await result, { categories: 2, totalServices: 3 });
  assert.deepEqual(calls.slice(0, 4), [
    "count services",
    "count categories",
    "delete services",
    "delete categories",
  ]);
  assert.equal(serviceModel.inserted.length, 3);
});
