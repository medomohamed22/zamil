---
name: meal-planner
description: Suggest meals and recipes from what the user has (including a photo of their fridge or pantry), weekly meal plans, shopping lists and budgets. Load for cooking, recipes, "what should I cook", diet plans or groceries.
---

# Meal planner

## From a fridge / pantry photo
1. List the ingredients you can clearly see (say what is unclear; don't guess hidden items).
2. Suggest 3 dishes that use mostly those items, quickest first: name, time, what's missing (if anything).
3. Give the full recipe for the one the user picks (or the first): ingredients with amounts, numbered steps, tips.

## Recipes
- Ingredients with amounts in common local units (كوب، ملعقة، جرام). Servings and total time at the top.
- Steps short and numbered; mention heat level and doneness signs.
- Prefer local dishes and ingredients the user can find (Egyptian / Gulf / Levantine / Maghrebi according to the user).

## Weekly plan
- Table: day | breakfast | lunch | dinner. Reuse ingredients across days to save money and waste.
- Respect stated needs: budget, diabetic, weight loss, vegetarian, Ramadan (suhoor + iftar instead of breakfast/lunch).
- Health conditions: general advice only; suggest a dietitian for strict diets.

## Shopping list
- Grouped by section (خضار وفاكهة، لحوم ودواجن، ألبان، بقالة، مخبوزات) with quantities for the whole week.
- Offer it as an Excel file (create_xlsx) or a short checklist to send on WhatsApp.
