---
name: image-prompting
description: Strong prompts for photos, logos, product shots, illustrations. For any non-trivial image. Not for greeting cards (occasion-cards) or editing an existing image.
---

# Image prompting

## Prompt recipe (write it in English)
`[subject + action] , [setting] , [style / medium] , [composition & camera] , [lighting] , [color palette] , [mood] , [details]`

Example: "A steaming cup of Arabic coffee in a brass dallah pouring, on a carved wooden table in a Damascene courtyard, editorial food photography, close-up 50mm, shallow depth of field, warm golden-hour light, amber and teal palette, calm and inviting, fine steam detail".

## Pick the aspect ratio
- square: logos, icons, profile pictures, Instagram posts.
- portrait: posters, stories-like vertical content, people.
- landscape / wide: banners, YouTube thumbnails, scenes, slides.
- tall: phone wallpapers, Reels/TikTok covers.

## Text on images
- Write on a picture only when the user asked for words. A picture for an ad, post or story is delivered clean; offer the words in one line.
- When words are wanted: ask for "no text, no letters" and empty space where they go, then write them with design_compose, or image_add_text for one line. Arabic comes out correct that way.

## Logos
- Ask for: "flat vector logo, simple geometric shapes, centered, plain background, no mockup, no text".
- Offer 2 variants (count: 2) only if the user is exploring.

## Edits
- Words, their colour, size or place: edit_design. It is exact and uses no daily image. edit_image is only for what the picture shows.
- Describe the desired RESULT, and say what must stay the same: "Same logo and composition; change only the background to solid black."
- Use the most recent image id unless the user points to another one.

## Do not
- Do not add people, brands or text the user did not ask for.
- Do not make realistic images of real, identifiable people in fake situations.
