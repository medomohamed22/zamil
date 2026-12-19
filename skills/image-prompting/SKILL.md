---
name: image-prompting
description: Write strong prompts for generate_image and edit_image — photos, illustrations, logos, posters, product shots, and images with Arabic text. Load for any non-trivial image request.
---

# Image prompting (muse-image-2.0)

## Prompt recipe (write it in English)
`[subject + action] , [setting] , [style / medium] , [composition & camera] , [lighting] , [color palette] , [mood] , [details]`

Example: "A steaming cup of Arabic coffee in a brass dallah pouring, on a carved wooden table in a Damascene courtyard, editorial food photography, close-up 50mm, shallow depth of field, warm golden-hour light, amber and teal palette, calm and inviting, fine steam detail".

## Pick the aspect ratio
- square: logos, icons, profile pictures, Instagram posts.
- portrait: posters, stories-like vertical content, people.
- landscape / wide: banners, YouTube thumbnails, scenes, slides.
- tall: phone wallpapers, Reels/TikTok covers.

## Text inside images
- Put the exact text in double quotes and name the script: `the Arabic word "بُن" in bold modern Arabic calligraphy`.
- Keep text short (1–4 words). Long sentences render badly — suggest adding long text later in a design tool.

## Logos
- Ask for: "flat vector logo, simple geometric shapes, centered, plain background, no mockup, no extra text".
- Offer 2 variants (count: 2) only if the user is exploring.

## Edits (edit_image)
- Describe the desired RESULT, and say what must stay the same: "Same logo and composition; change only the background to solid black."
- Use the most recent image id unless the user points to another one.

## Do not
- Do not add people, brands or text the user did not ask for.
- Do not make realistic images of real, identifiable people in fake situations.
