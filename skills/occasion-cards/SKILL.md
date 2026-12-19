---
name: occasion-cards
description: Design greeting cards and posters for occasions — Ramadan, Eid al-Fitr, Eid al-Adha, Mother's Day, birthdays, weddings, graduation, new baby, Islamic new year, national days — with correct Arabic text. Load before making any occasion card or greeting image.
---

# Occasion cards

## Steps
1. generate_image for the BACKGROUND only — no text in the prompt ("no text, no letters"), leave empty space where the text goes (e.g. "empty space in the upper third").
2. Add the text with design_compose (or image_add_text for one line). Never ask the image model to write Arabic.
3. view_image once to check; fix overlaps, then stop.

## Text ideas (pick one, keep it short)
- رمضان: "رمضان كريم"، "رمضان مبارك"، "كل عام وأنتم بخير"
- عيد الفطر / الأضحى: "عيد مبارك"، "عيد سعيد"، "تقبل الله منا ومنكم"، "كل عام وأنتم بخير"
- عيد الأم: "كل سنة وانتي طيبة يا أمي"، "ست الحبايب"
- عيد ميلاد: "عيد ميلاد سعيد يا {name}"، "كل سنة وانت طيب"
- زواج: "بارك الله لكما وبارك عليكما وجمع بينكما في خير"
- مولود: "مبروك المولود، جعله الله من الذرية الصالحة"
- تخرج: "ألف مبروك التخرج"
- رأس السنة الهجرية: "كل عام وأنتم بخير بمناسبة العام الهجري الجديد"
Add the user's name or family name when given ("من عائلة ...").

## Look per occasion (background prompt hints)
- رمضان: crescent moon, fanous lanterns, night sky deep blue/purple, gold accents.
- العيد: warm gold and teal, soft bokeh lights, mosque silhouette or geometric Islamic pattern, sweets (كحك) for Eid al-Fitr, sheep motif only if asked for Eid al-Adha.
- عيد الأم: soft pink/peach flowers, warm light.
- Birthday: balloons, confetti, cake, bright colors.
- Wedding: white and gold, flowers, elegant.

## Typography
- Title: Amiri (classic, Islamic occasions) or Cairo bold (modern); 9–12% of image height; gold #D4AF37 or white with a soft shadow.
- Second line: Tajawal, ~45% of the title size.
- Sizes: WhatsApp/Instagram post 1080×1080, Story/Status 1080×1920 (use image_crop_resize presets).
