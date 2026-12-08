---
name: designs
description: Use when Kirubel asks for a new design, a redesign, mockups, concepts or "something different" for any screen, object, scene or visual, in any project, unless he says not to use this skill.
---

# Mender designs

## Overview

Bring two or three genuinely different concepts, each a whole idea with its own rough render, and talk them over before building one out. "Different" means different *kind of thing*, not a new frame around the old pieces. This process produced the Aurio player's lectern / map table / magic lantern (2026-10-22) after fourteen passes that kept reshuffling the same parts.

This is a *process*, not a style. Never carry the content of past concepts (the lectern, map, lantern, oak, brass, amber glow) into a new job. Anything he says to skip when invoking it ("no studio", "no fan-out", "don't use X") is dropped for that job.

## Process

1. **Load everything first.** The brief, every earlier attempt (look at the renders, not just the names), and the thing he already loves, which is the quality bar. Write a ban list of every rejected element, in his words.
2. **Find today's real screen.** If the thing already exists in the app, look at it (screenshot it, read its widget) before anything else. When he names something loosely ("a player at the bottom", "the book page"), it almost always means a feature the app already has, so match it to that first instead of guessing. Use his real data at his real volume: his covers, his titles, his fifteen-and-growing downloads, not four tidy examples. Downloads round one was built for four books and he threw all of it out: "none of these can handle a lot".
3. **Write the answer sheet.** The jobs the design must do, as rows, starting with everything today's screen does. Nothing it does may be lost (the next book still opens on tap, the author still leads somewhere). Small features reuse an existing room or drawer rather than getting a new one. For a player: the book, the chapter, the times, progress you can grab and drag, each control, the related books, where it lives and how you arrive. Every concept has to fill every row its own way.
4. **Go wide privately.** List ten or more metaphors from different families: an object, a journey, light or projection, architecture, a mechanism, nature. Kill any where a row collapses into a banned element, needs text you can't read at phone size, or ends up as a bar of buttons. Keep the ones where the data *is* a property of the thing: page-block thickness is progress, a road's stops are chapters, the slides left in a rack are what's to come.
5. **Pick three from different families.** Each gets a different room, a different object, a different way of showing text and a different gesture.
6. **Build the foundation once.** Lift the renderer, materials, lighting and post from the quality-bar scene, not its objects, so the concepts differ in idea rather than polish. Each concept is just a body file on top. For three.js scenes, use the studio below.
7. **Fan out.** One agent per concept, in parallel, each with the filled-in brief in `brief-template.md`. Drafts go in a drafts folder, and only the final takes the next number.
8. **Review as him.** Look at every final at full size. Send one targeted fix pass per concept, under a new letter (`B03b`, `N02b`), and send it to the same agent with SendMessage so it keeps its build context. Never overwrite. Crop in on the object the concept hinges on before you judge it; at phone size first renders are usually too big, too small, or lost against a busy background.
9. **Present, then talk.** Show them side by side as inline images, with one plain line each on how it answers the sheet. Then lay them in front of him on Mender's drafting table: pin every pass (with its HTML page, if it was drawn as one) and call `show_on_table` on the room so they stand side by side, or on a pass or page. Never open a compare page or any design HTML in Chrome or another browser; outside Mender, where there is no table, a compare page goes in a *new* Chrome tab without bringing it to the front, as a `file://` URL (the studio server only serves the studio folder). Ask one question. A fix is always a new number or letter. Never rename or move a render he has seen, and keep a gallery page of every version so nothing he saw ever goes missing. He often wants to talk before choosing ("I'd rather talk it over"), so when he does, put the pictures in the reply first and ask one open question about them, not another set of options.

## Changing something he already picked

Most later work is adding to a pick, not replacing it, and the two failures here were both overreach.

- **"Add X to Y" means Y stays exactly as it is.** Asked to add the library way and his other books to Home, the round redesigned Home, and he said "you moved away what's home". Keep the picked render pixel-identical and extend around it: pull the camera back, add the room beside it, put the new thing in free space.
- **Fix only the element he pointed at.** He said one link on the book desk was hard to notice and the pass redid its neighbours too; he wanted those back. Everything he didn't name stays as he last saw it.
- **Take his word in its plain, small sense.** "A decoration" is a small object standing on a shelf or on the books, not a sign, plaque, frame or box on the wall. When a word could mean a small thing or a big one, draw the small one.
- **What matters must be visible by name.** An action he relies on (the next book in a series) gets its title readable, not a little flag or slip. Information he never uses (megabytes under every tray) comes off.

## The drafting table

In a Mender session the project's designs live on its drafting table (`design/board.json`, the pinned sheet on Mender's rack), through the `mender` tools. Read `drafting_table` before step 1: its passes, never list and his notes are the ban list and the earlier attempts. Then `pin_pass` every concept and every fix the moment you have looked at it (side-by-side options share one question; states, drafts and close-ups go in as variants), `pick` the moment he chooses, `note` what he says in his words, `set_plan` once a part is settled and `set_flow` once the whole thing can be walked through. The board is what he browses later, so a pass that is only in a folder is lost to him.

## What the review pass catches

| Seen | Fix |
|---|---|
| The thing the concept hinges on (e.g. progress) is hidden by the camera angle | Turn the object or move the camera until it reads at phone size |
| Text sits in a bordered lit panel | It's the old card again. Put the text *in* the medium: typeset on a page, painted on a slide, a flag on a map |
| A prop accidentally looks like a banned one (a lantern's back read as a drawer) | Change the angle or the part |
| Empty bands, black voids, things under the status bar or back button | Reframe, or fill with something placed on purpose |
| Controls in a row | Each control becomes a different physical part of the thing |
| A signature piece from an earlier design creeps back in because he liked it | Cut it. Liked once is not licence to reuse |
| The concept's key object is a giant slab eating the bottom of the room, or a speck you can't read | Rescale to how big the real thing would look there, and crop in to check |
| An added object merges into what's behind it (a book against a full shelf, a lamp against an ornament) | Move it to clear ground or bring it forward, against something plainer |
| New things crowd the greeting, search button or status bar | Move them down into clear wall |
| Something that must appear in every room is shown in only one | Render it in two rooms with different cameras, at the same on-screen size, to prove it rides along |
| A shared fix brief sent to every concept came back with the same part on all of them | Never name an example object in a brief that goes to all concepts; give each concept its own part, native to its object |
| A shortcut or link reads as a sign stuck on the scene | Make it an object that belongs there, standing on something, with a contact shadow |

## Studio (three.js phone mockups)

`~/Documents/dev/aurio/design/studio/`, on the machine that has the Aurio checkout: the durable copy of the scene kit. It has `scene.js` (the Home wall), `p2/head.js` + `p2/tail.js` (shared renderer, materials, book helpers, GTAO+bloom+grade), `p2/build.sh NN-name "&cam=x,y,z,tx,ty,tz&fov=.."` (concatenates `p2/NN-name.body.js`, renders a 390×844@2x frame), `tools/serve.mjs`, `tools/shot.mjs`, and the fonts, covers, spines and three r170. Serve it with `node tools/serve.mjs . 8770`. The concept bodies for 15–17 in `p2/` show how a body file is put together, not ideas to reuse. Never work only in `/tmp`, because it's wiped on reboot. Where it isn't there (another laptop), build the same shape inside the project's own `design/` folder instead: a shared head and tail, one body file per concept, a headless screenshot script.
