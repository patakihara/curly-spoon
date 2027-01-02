# The basic pieces, and what a tree must be able to say

From reading all 71 component files (550 elements, 2,111 style declarations, 101 different CSS properties). `count.py` gives each of
the 101 a piece that would take it; none is left over, 2 are for the web only. Not proven: that they then look the same (part B).

## Where the tree stands
A thing keeps its whole schema { config, data, state, statePolicy, computed, contract }. A tree reads only the contract: its props, its
children, its intents. None of the 71 files needs more today. What some keep themselves is not the app's state: hover and focus, a
measured width (Badge, Menu, GridLayout, Header, ListRow, TabBar, BottomSheet), half-typed numbers (RangeField), a first look (Splash).

## Basic pieces: 14, and one doubtful
| piece | its props |
|---|---|
| box | fill, corners (each), edge line, shadow, clip, size (fixed, %, min, max, by proportion), padding, bleed (negative margin), opacity, scale, move |
| row, column | gap, along, across, child takes the rest; wraps |
| stack | children pinned to edges, in order; fills |
| grid | columns by smallest or largest width; rows first (RowShelf) |
| scroll | direction, snap, side room, pinned heading, own scroll bar, which child to keep in view |
| text | size, weight, family, stretch, colour, lines, align, figures of one width, shorter words where the long don't fit |
| image | one picture or four, corners, colour while empty |
| icon | name, size, filled, mirrored in right-to-left |
| press | what it sends, where it shows (own box or a named part), ring, its role and label |
| field | words, number (keeps what is typed until it is valid), date; hint |
| slider | SeekBar |
| bar | start, middle, end, with the middle truly centred (Header) |
| popup | beside what opened it, kept on screen (Menu) |
| morph | from one child to another (Find); doubtful as a basic piece, could be a motion (part C) |
bar, popup and morph are today's own-code files. Blur, mask and grey veil are used by two files only (Header's glow, CoverMarks' veil).

## What a tree must say
1. a piece or component, with values from: a look (`titleSize`), a contract prop (`title`), or fixed
2. children, and where those given from outside go
3. only if: a prop is there or equals; a look says so; a status (picked, current, pressed); a list has any. 136 conditions today; 47 of them
   only ask which component a child is, because a template must name what it draws: those go
4. once for each: options, entries, groups, letters. 109 today; many are "one or none" and become 3
5. a second tree while loading: 3 files (GridCard, ListRow, Carousel)
6. names of pieces for the animations: 106 fixed ones today
7. role, label, busy, hidden: 23 labels, 11 hidden, 3 dialogs, 2 statuses. Easy to forget, as the look is the same without
8. settings for what it holds: hurdle 1
9. a value between two looks by progress: header collapse (part C)
Sums are not needed as far as I can see: each is "one look or another" (ToggleSwitch's thumb, ListRow's line start), a size a piece can
work out (Header's room, RowShelf's column, DetailHeader's picture), or a number for the JSON (CoverMarks' `min(radius, 24) * 0.6`).

## Written out by hand, not drawn (the format is a sketch)
```
gridCard                                     press shows: image
  column
    stack
      image  by proportion 1, corners artRadius, empty artFill   ← image
      coverMarks ← dot, dimmed, badge        if any
    column  padding bodyPad, gap bodyGap
      text  titleSize, lines titleLines      ← title
      text  subSize, subColor                ← subtitle   if no progress
      progressBar                            ← progress   if progress

tabBar
  scroll across, keep: picked
    stack
      row   each option → tab
      box   indicator, pinned to bottom, as wide as: picked

listRow                                      press shows: itself
  row  gap, padding
    image thumb / text number                either
    column fills
      text ← title
      row  badge, icon, text ← subtitle
    icon trailing                            if it opens something
    children: actions, move, more            in the row: nothing to measure
  box line, pinned to bottom                 if divider

header
  bar
    start:  children: start
    middle: children: middle
    end:    children: end
```
