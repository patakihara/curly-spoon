// Backdrop Nav — the FAKE BACKEND's catalog: Auralis's example data (this repo's branch main, design/app/placeholders), all invented.
// Its pictures are in app/art (branch main, web/public/art: photos from picsum.photos). Auralis names few songs and
// episodes; the rest of those titles were made up to go with them. An id is its title; where two things share one, the later has '~<kind>' after
// it, which is never shown (plain).
export const plain = s => typeof s === 'string' ? s.replace(/~\w+/g, '') : s;

// artist, genre, albums: [title, year, picture, songs]
export const MUSIC = [
  ['Deep Inertia', 'Electronic', [
    ['Tears of Ice', 2022, 'tears-of-ice', ['Tears of Ice', 'Glass Coast', 'Winter Signal', 'Still Water', 'Frost Lines', 'Northern Hum', 'Slow Thaw', 'Thaw']],
    ['Heartbeats in Silence', 2024, 'deep-inertia', ['Heartbeats in Silence', 'Down the Hall', 'Needle in the Groove', 'Heartbeats in Silence (Night Version)']],
    ['Shadows and Sighs~album', 2020, 'shadows-and-sighs', ['Low Sun', 'Shadows and Sighs', 'Blind Corner', 'The Long Exhale', 'Grey Matter', 'Undertone', 'Half Asleep', 'Curtain', 'Last Light Out']],
    ['Between Two Worlds~album', 2018, 'between-two-worlds', ['Departures', 'Between Two Worlds', 'Customs', 'Dual Time', 'Window Seat', 'Holding Pattern', 'Arrivals']],
    ['Early Light', 2015, 'the-quiet-lodger', ['Early Light']], ['Silent Rooms', 2019, 'deep-inertia-radio', ['Silent Rooms']], ['Cold Front', 2021, 'foggy-trails', ['Cold Front']],
    ['Rarities 2015–2020', 2021, 'fragments-of-the-wind', ['Rarities']], ['Live at the Harbour', 2023, 'escapes-and-moons', ['Live at the Harbour']]]],
  ['Sonic Tales', 'Pop', [
    ['Between Lines of Light', 2023, 'between-lines-of-light', ['Between Lines of Light', 'Margins', 'Small Print', 'Read Me Slowly', 'Dog-Eared', 'Chapter and Verse', 'Bookend', 'Lamp On, Door Ajar', 'Afterword']],
    ['Paper Lanterns', 2021, 'paper-lanterns', ['Paper Lanterns', 'String of Lights', 'August Fair', 'Paper Cuts', 'Tea Candle', 'Folded Twice', 'Float', 'River Procession', 'Ash by Morning', 'One for the Water']],
    ['Coastlines', 2018, 'signal-noise', ['Field Recording, Pier 4', 'Coastlines', 'Groyne', 'Sandbar', 'Ferry Times', 'Spring Tide', 'Pebble Count']]]],
  ['Soul Vertex', 'Rock', [
    ['Escapes and Moons', 2022, 'escapes-and-moons', ['Escapes and Moons', 'Fire Exit', 'Crescent', 'Getaway Car Radio', 'Tidal Lock', 'Night Bus North', 'Dark Side Parking', 'Waning', 'New Moon']],
    ['Salt and Static', 2024, 'salt-and-static', ['Salt and Static']],
    ['Salt Lines', 2020, 'the-salt-cartographer', ['Salt Lines', 'High Desert', 'White Knuckle', 'Mirage', 'Two Lanes', 'Heat Haze', 'Last Pump for Miles', 'Rust']]]],
  ['Fleeting Verses', 'Folk', [
    ['Golden Scars', 2023, 'golden-scars', ['Golden Scars', 'Kintsugi', 'Mended', 'Barley Field', 'Hand-Me-Down', 'The Weight of Gold', 'Stitches', 'Good as Broken']],
    ['Fragments of the Wind', 2021, 'fragments-of-the-wind', ['Fragments of the Wind']],
    ['Salt Year', 2019, 'the-ink-orchard', ['Salt Year', 'Ploughed Under', 'Dry Well', 'Letters to the Bank', 'Rain, Finally', 'Second Harvest']]]],
  ['Harbour Lights', 'Jazz', [
    ['Tidewater~album', 2017, 'the-long-meridian', ['Night Ferry', 'Tidewater', 'Rope and Pulley', 'Lights on the Quay', 'Slack Tide', 'Brass Buttons', 'Pilot Boat', 'Home by Six']]]],
  ['Adam Rivers~artist', 'Acoustic', [
    ['Foggy Trails~album', 2016, 'foggy-trails', ['Foggy Trails', 'Boot Room', 'Cairn', 'Switchback', 'Nobody Up Here', 'Thermos', 'The Way Down']]]]
];
// author, genre, books: [title, year, how many chapters or what they are called, picture]
export const BOOKS = [
  ['Evelyn Harper', 'Fiction', [
    ['The Salt Road', 2018, 11, 'salt-and-static'],
    ['Shadows and Sighs', 2019, ['Prologue', 'The Harbour at Dusk', 'A Letter Unsent', 'Low Tide', 'The Keeper’s Daughter', 'Salt in the Wound', 'The Lighthouse Stair', 'Fog Over the Quay', 'What the Gulls Knew', 'The Long Crossing', 'Anchors', 'Epilogue'], 'shadows-and-sighs'],
    ['A Grain of Salt', 2020, 13, 'fragments-of-the-wind'], ['The Lantern Keeper', 2022, 14, 'paper-lanterns'],
    ['Low Water', 2012, 10, 'escapes-and-moons'], ['High Water', 2014, 11, 'signal-noise'], ['The Quiet Hours', 2024, 9, 'the-long-read']]],
  ['Iris Calloway', 'Mystery', [['The Quiet Lodger', 2023, 14, 'the-quiet-lodger']]],
  ['Tomas Arden', 'History', [['The Long Meridian', 2021, 24, 'the-long-meridian']]],
  ['Adam Rivers', 'Biography', [['Foggy Trails', 2017, 10, 'foggy-trails'], ['Salt of the Earth', 2019, 12, 'golden-scars']]],
  ['Linnea Frost', 'Mystery', [['The Ink Orchard', 2024, 12, 'the-ink-orchard']]],
  ['Rosa Elin', 'History', [['The Salt Cartographer', 2022, 38, 'the-salt-cartographer'], ['The Glass Archivist', 2025, 12, 'between-lines-of-light']]],
  ['Maya Lind', 'Science', [['Between Two Worlds', 2016, 11, 'between-two-worlds']]]
];
// host, genre, shows: [title, episodes, the newest first, picture]
export const SHOWS = [
  ['Nadia Berg', 'Culture', [['The Long Read', ['The Night Ferry', 'Salt in the Ledger', 'The Lighthouse Letters', 'A Map With No Roads', 'Weather for Ships', 'Rereading the classics', 'The Bell at Low Tide', 'Forty Winters of Post', 'A House Made of Doors', 'The Clockmaker’s Apprentice'], 'the-long-read']]],
  ['Jonas Vale', 'Science', [['Signal & Noise', ['The Quiet Band', 'Why Radios Hum', 'Static Between Stations', 'Lost in Compression', 'The Loudest Animal', 'Numbers at Midnight', 'What a Microphone Hears', 'Echo Location'], 'signal-noise']]],
  ['Theo Marsh', 'Music', [['Deep Inertia Radio', ['Thursday, 15 August', 'Wednesday, 14 August', 'Tuesday, 13 August', 'Monday, 12 August', 'Winter tapes, part two', 'Winter tapes, part one', 'The harbour set', 'Requests hour'], 'deep-inertia-radio']]],
  ['Ada Quill', 'Culture', [['Sonic Tales~show', ['The Tape Nobody Played', 'A Studio by the Sea', 'The Wrong Speed', 'Second Chair', 'Hidden Track'], 'sonic-tales']]],
  ['Ruth Amari', 'True crime', [['Tears of Ice~show', ['Meltwater', 'The Empty Sledge', 'Whiteout', 'What the Glacier Kept', 'Base Camp', 'A Set of Footprints'], 'tears-of-ice']]],
  ['Sanna Heikki', 'Culture', [['Fleeting Verses~show', ['Poems for a Night Train', 'The Shortest Line', 'Read Aloud', 'Rhymes with Orange', 'By Heart'], 'fleeting-verses']]],
  ['Mira Holt', 'Nature', [['Tide Tables', ['Spring Tides'], 'evelyn-harper']]]
];
// what only a search finds, as it is not in the library: [kind, title, whose (a creator or, a show's, its host), year, picture, a show's genre]
export const OUTSIDE = [
  ['album', 'Salt Flats', 'Deep Inertia', 2022, 'tears-of-ice'],
  ['song', 'Salt Water', 'Deep Inertia', 2024, 'deep-inertia'], ['song', 'Salt of the Sea', 'Soul Vertex', 2024, 'salt-and-static'], ['song', 'Salt', 'Fleeting Verses', 2021, 'fragments-of-the-wind'], ['song', 'Salted', 'Deep Inertia', 2022, 'tears-of-ice'],
  ['book', 'The Saltwater Diaries', 'Adam Rivers', 2020, 'foggy-trails'], ['book', 'Salt Roads', 'Maya Lind', 2018, 'between-two-worlds'], ['book', 'Salt and Stone', 'Maya Lind', 2021, 'between-two-worlds'],
  ['show', 'Salt & Signal', 'Mira Holt', 2025, 'signal-noise', 'Nature']
];
// the albums Auralis suggests by the artists you play, and the books and shows it suggests: none of them in the library
export const SUGGESTIONS = [
  ['album', 'Night Kiosk', 'Sonic Tales', 2025, 'paper-lanterns'], ['album', 'Overpass', 'Soul Vertex', 2025, 'escapes-and-moons'], ['album', 'Hedgerow', 'Fleeting Verses', 2025, 'golden-scars'],
  ['album', 'Breakwater', 'Harbour Lights', 2022, 'the-long-meridian'], ['album', 'Lantern Walk', 'Adam Rivers~artist', 2020, 'foggy-trails'],
  ['book', 'The Ferryman’s Year', 'Evelyn Harper', 2025, 'fragments-of-the-wind'], ['book', 'A Room Above the Shop', 'Iris Calloway', 2025, 'the-quiet-lodger'], ['book', 'Maps for the Lost', 'Tomas Arden', 2019, 'the-long-meridian'],
  ['book', 'Cold Harbour', 'Linnea Frost', 2023, 'the-ink-orchard'], ['book', 'The Paper Coast', 'Rosa Elin', 2021, 'between-lines-of-light'],
  ['show', 'Small Hours', 'Petra Lund', 2025, 'the-long-read', 'Culture'], ['show', 'Loose Threads', 'Ines Moor', 2024, 'sonic-tales', 'Culture'], ['show', 'Under the Ice', 'Karl Voss', 2025, 'tears-of-ice', 'Science'],
  ['show', 'The Verse Room', 'Lea Sand', 2023, 'fleeting-verses', 'Culture'], ['show', 'Late Frequencies', 'Omar Teal', 2025, 'deep-inertia-radio', 'Music']
];
// the books Auralis features, with what each is about, none of them in the library: [title, author, the day it came out, minutes, picture, about]
export const FEATURED = [
  ['The Weather Ledger', 'Tomas Arden', '2024-03-12', 977, 'the-long-meridian', 'For two hundred years one family wrote down the weather at the mouth of a river. When a storm arrives that the ledger had already described, its last keeper has to decide who else should read it.'],
  ['A House Without Stairs', 'Iris Calloway', '2025-09-02', 641, 'the-quiet-lodger', 'A surveyor is sent to measure an empty house and finds one room more each day. The owner insists there have always been nine. The neighbours remember seven.'],
  ['Salt Hands', 'Evelyn Harper', '2023-05-18', 768, 'golden-scars', 'Three sisters inherit a salt works that has not made a profit since the war. Each has a plan for it, and none of them has told the others the whole of it.'],
  ['What the Moss Knows', 'Maya Lind', '2022-10-04', 512, 'foggy-trails', 'The slowest plants on earth keep the longest records. A walk through forests, bogs and city walls with the people who have learned to read them.'],
  ['The Last Ferry North', 'Linnea Frost', '2025-01-21', 594, 'tears-of-ice', 'Eleven passengers board the last crossing before the ice. Ten get off. The harbour master has one night to find out whose ticket was never collected.'],
  ['Letters to the Glassmaker', 'Rosa Elin', '2021-11-09', 1103, 'between-lines-of-light', 'A box of unanswered letters leads a young archivist from Venice to a furnace on the northern coast, and to a craft that was meant to be forgotten.']
];
// songs that are not in the library and play at once (Auralis streams them): [title, its album]
export const STREAMED = [
  ['White Pan', 'Salt Flats'], ['Closing Time, Platform 2', 'Night Kiosk'], ['Clover Leaf', 'Overpass'], ['Blackthorn', 'Hedgerow'], ['Sea Wall', 'Breakwater'], ['Wax', 'Lantern Walk'],
  ['Mineral', 'Salt Flats'], ['Coins for the Machine', 'Night Kiosk'], ['Hard Shoulder', 'Overpass'], ['Wren', 'Hedgerow'], ['Groundswell', 'Breakwater'], ['Second Gate', 'Lantern Walk']
];
// what Auralis answers for Browse, by id (app/fake-backend.js words it as Auralis does)
export const HOME = {
  quick: ['Between Lines of Light', 'The Quiet Lodger', 'Deep Inertia Radio', 'Tidewater~album', 'The Long Meridian', 'The Long Read'],
  forgotten: ['Coastlines', 'Foggy Trails~album', 'Between Two Worlds', 'Signal & Noise', 'Paper Lanterns', 'The Salt Road'],
  upNext: ['Winter tapes, part one · Deep Inertia Radio', 'Shadows and Sighs', 'Salt in the Ledger · The Long Read', 'Foggy Trails', 'The Quiet Band · Signal & Noise', 'Meltwater · Tears of Ice~show'],
  topSongs: { halfYear: ['Heartbeats in Silence · Heartbeats in Silence', 'Golden Scars · Golden Scars', 'Night Ferry · Tidewater~album', 'Paper Lanterns · Paper Lanterns', 'Mirage · Salt Lines', 'Afterword · Between Lines of Light', 'Glass Coast · Tears of Ice'],
    all: ['Coastlines · Coastlines', 'Undertone · Shadows and Sighs~album', 'Heartbeats in Silence · Heartbeats in Silence', 'Cairn · Foggy Trails~album', 'Kintsugi · Golden Scars', 'Crescent · Escapes and Moons', 'Rust · Salt Lines'] },
  topAlbums: { halfYear: ['Heartbeats in Silence', 'Tidewater~album', 'Golden Scars', 'Salt Lines', 'Paper Lanterns'], all: ['Shadows and Sighs~album', 'Coastlines', 'Escapes and Moons', 'Salt Year', 'Foggy Trails~album'] },
  because: 'Heartbeats in Silence'
};
export const PEOPLE_ART = { 'Deep Inertia': 'deep-inertia', 'Sonic Tales': 'sonic-tales', 'Soul Vertex': 'salt-and-static', 'Fleeting Verses': 'fleeting-verses', 'Harbour Lights': 'escapes-and-moons', 'Adam Rivers~artist': 'adam-rivers',
  'Evelyn Harper': 'evelyn-harper', 'Iris Calloway': 'the-quiet-lodger', 'Tomas Arden': 'the-long-meridian', 'Adam Rivers': 'adam-rivers', 'Linnea Frost': 'the-ink-orchard', 'Rosa Elin': 'the-salt-cartographer', 'Maya Lind': 'between-two-worlds' };
// a playlist: name, genre, and the songs as [album, its song's place]
export const PLAYLISTS = [
  ['Late walks', 'Electronic', [['Heartbeats in Silence', 0], ['Between Lines of Light', 0], ['Golden Scars', 0], ['Shadows and Sighs~album', 0], ['Paper Lanterns', 0], ['Escapes and Moons', 0], ['Tidewater~album', 0], ['Tears of Ice', 3]]],
  ['Salt Road Drive', 'Rock', [['Escapes and Moons', 3], ['Salt Lines', 4], ['Between Lines of Light', 6], ['Shadows and Sighs~album', 2], ['Salt Lines', 1], ['Golden Scars', 5], ['Salt Lines', 6], ['Escapes and Moons', 5], ['Foggy Trails~album', 3], ['Between Two Worlds~album', 4]]]
];
// a series, in reading order: name, its author, genre, books
export const SERIES = [
  { name: 'The Harbour Quartet', author: 'Evelyn Harper', genre: 'Fiction', books: ['The Salt Road', 'Shadows and Sighs', 'A Grain of Salt', 'The Lantern Keeper'] },
  { name: 'Tidewater', author: 'Evelyn Harper', genre: 'Fiction', books: ['Low Water', 'High Water'] }
];
// what was asked for, the newest first: how it stands (searching · downloading · importing · failed · done) and, failed, why
export const REQUESTED = [
  { id: 'The Glass Archivist', status: 'searching' }, { id: 'Tide Tables', status: 'searching' },
  { id: 'Salt and Static', status: 'downloading', percent: 64 }, { id: 'The Salt Cartographer', status: 'downloading', percent: 18 }, { id: 'The Lantern Keeper', status: 'downloading', percent: 30 },
  { id: 'Fragments of the Wind', status: 'importing' },
  { id: 'A Grain of Salt', status: 'failed', why: 'download' }, { id: 'The Ink Orchard', status: 'failed', why: 'notFound' },
  { id: 'Golden Scars', status: 'done' }, { id: 'The Quiet Lodger', status: 'done' }, { id: 'The Long Read', status: 'done' }
];
// neither here nor asked for (what is asked for and not done is not here either)
export const ABSENT = ['Early Light', 'Silent Rooms', 'Cold Front', 'Rarities 2015–2020', 'Live at the Harbour', 'Low Water', 'High Water'];
// how far a book or an episode has been listened to, 0 to 1
export const BEGUN_BOOKS = { 'The Quiet Lodger': 0.55, 'The Long Meridian': 0.1, 'Shadows and Sighs': 0.64, 'Foggy Trails': 0.35 };
export const BEGUN_EPISODES = { 'The Night Ferry · The Long Read': 0.4, 'Winter tapes, part two · Deep Inertia Radio': 0.6 };
export const FINISHED = ['The Lighthouse Letters · The Long Read', 'Weather for Ships · The Long Read', 'Static Between Stations · Signal & Noise', 'The Wrong Speed · Sonic Tales~show', 'Whiteout · Tears of Ice~show'];
export const NEW_EPISODES = ['The Long Read', 'Deep Inertia Radio', 'Sonic Tales~show'];
export const SUGGESTED = ['Salt and Static', 'Deep Inertia', 'The Quiet Lodger', 'The Long Read', 'Evelyn Harper'];
export const WORDLESS = ['Field Recording, Pier 4', 'Northern Hum', 'Frost Lines'];
export const LYRICS = { 'Heartbeats in Silence': ['Heartbeats in silence, counting down the hall', 'Every room you left still holds the sound', 'I keep the record spinning, needle in the groove', 'Static on the tape where your voice used to move', 'Morning finds the window, dust inside the light', 'And the song plays on without you tonight', 'Heartbeats in silence, nothing left to say', 'Only the hum of the ice giving way'] };
export const NOTES = {
  'The Night Ferry': 'A crossing that should take forty minutes is logged at six hours, and nobody aboard remembers the wait. We follow the paper trail back to one harbour office.',
  'Salt in the Ledger': 'How a family of salt merchants kept two sets of books for a hundred years, and what the second set says about the town that trusted them.',
  'The Lighthouse Letters': 'Forty years of letters from keepers who never met, passed along the coast one relief boat at a time.',
  'A Map With No Roads': 'An atlas printed in 1911 shows a valley that was never surveyed. Someone walked it anyway, and left notes in the margins.',
  'Weather for Ships': 'The shipping forecast, read four times a day for a century, and the people who still set their evenings by it.',
  'Why Radios Hum': 'Mains hum, ground loops and the one fix every engineer learns twice.',
  'The Quiet Band': 'The one stretch of spectrum nobody is allowed to use, and the telescope that needs it that way.',
  'The Tape Nobody Played': 'A reel found in a studio wall, labelled in a hand nobody recognises, and the song on it that was never released.',
  'Wednesday, 14 August': 'New releases from the harbour scene, and an hour of slow electronics for the late shift.',
  'Thursday, 15 August': 'A live set from the pier, recorded as the tide came in.'
};
