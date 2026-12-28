# Recipe ingredient lines are stored parsed, with the raw line kept

Recipes held their ingredients as a flat JSON string array, which cannot scale
servings, convert units or link steps to ingredients. Migration 015 adds
`recipe_ingredients`: one parsed row per **Ingredient line** (quantity, unit,
name, note, heading) with the raw line kept alongside. Writers dual-write the
legacy `recipes.ingredients` JSON during the transition so existing readers
keep working, and `backfillRecipeIngredients` parses older recipes lazily,
per recipe, on open. Once every surface reads the structured rows, the legacy
column, the dual-write and the backfill are removed together.

## Considered options

- Parsing on read only — rejected: no stable row identity or position for
  editing and step-ingredient links.
- Big-bang cutover of every reader in the same release as the schema —
  rejected: the wall and the companion would have to change together, and a
  released wall could not read a restored backup.
