---
name: flowcell-theme
description: Create, sample, or change a FlowCell theme from the user's chosen look, textures, images, colors, or other references. Use for $flowcell-theme or requests to make a FlowCell theme; route Main texture samples to the existing texture workflow.
---

# FlowCell theme

`$flowcell-theme` is the reusable entry point for FlowCell theme work. The user may supply the page, desired look, references, and any special instructions with the keyword. If the keyword is the whole request, ask what theme they want and for any source links or files needed to create it. Do not assume a material, a past sample, or a Fab listing.

For a Main page theme based on textures:

1. Read `../../../.claude/skills/main-texture-sample/SKILL.md` and follow its linked resources relative to that skill's directory. It covers obtaining the user's sources, matching each to its reference, producing samples, and turning an approved sample into a theme.
2. Unless the user says otherwise, a single supplied texture is used for the background, rails, and buttons. Show the full page with buttons in each of the A, B, and C texture sizes. Use thin white lit button text unless the user specifies another label appearance. Honor explicit choices for individual pieces, sizes, or labels.
3. Use full 8K source maps when available, or the source's largest available resolution. Never substitute a different texture or fabricate a match for a missing reference. If the source cannot be identified or accessed, explain what is missing.
4. Show the samples and get the user's choice and approval before the theme-building stage, as described in the texture skill. A request for samples alone does not authorize changing or activating a theme.

For other FlowCell theme work, establish the requested page and look, inspect the current project and relevant theme instructions, and use the appropriate existing theme workflow. Do not impose the texture sample procedure, 8K maps, or sample defaults on a color-only or other non-texture request. Follow the user's scope and the repository instructions; preserve unrelated changes and do not use Memtrace unless explicitly requested.
