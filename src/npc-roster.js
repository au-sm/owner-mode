// NPC roster (build 4). Every person you can talk to is one entry here. To add an employee, add an entry; no code changes.
//
// Entry fields
//   id        unique id
//   name      shown in the dialogue panel ("" for anonymous archetypes such as fans)
//   role      shown under the name, also used in the E prompt ("Talk to <name or role>")
//   avatar    character kind for characters.spawn: business | guest | reporter | physio | staff | vendor | fan | pedestrian | home | away
//   female    true / false (optional)
//   outfit    { jacket, shirt, pants } colours (optional; a jacket gives a suit)
//   number    shirt number for avatar 'home' / 'away' (optional)
//   home      { room: 'owner-office' | 'locker-room' | 'media-center' | 'suites' }  (people who live in an interior), or
//             { archetype: 'fan' | 'server' | 'visitor' }  (used by the concourse and district crowds)
//   routine   'wander' (walk to random free spots in the room) | 'desk' (stay near the first free spot) ; optional
//   idle      clips used while idling: Idle_Loop, Idle_Talking_Loop, phone
//   lines     { topic: [lines] }. Topics picked by club state: win, draw, loss (last result), rich, broke (cash),
//             happy, unhappy (fans), first (no match yet), any (always eligible). Placeholders: {club} {cash} {fans}
//             {record} {last} {next} {match} {season} {ticket} {food}
//   persona   optional, 1-2 sentences about who they are; used for typed chat (AI replies)
//   choices   up to 3 { label, reaction, reply?, action? }. reaction = nod | wave | cheer | clap | selfie | phone | leave.
//             action = { panel: 'finance' | 'season' | 'tickets' | 'concessions' | 'store' | ... } opens an EXISTING panel only.
export const ROSTER = [
  { id: 'assistant', persona: "Organised and warm, has run the owner's diary for three seasons, knows everyone in the building.", name: 'Maya Okafor', role: 'Executive assistant', avatar: 'business', female: true,
    outfit: { jacket: 0x2b2f3a, shirt: 0xf4f4f0, pants: 0x22252c }, home: { room: 'owner-office' }, routine: 'desk', idle: ['phone', 'Idle_Talking_Loop'],
    lines: { any: ["Morning, boss. Today's briefing: we have {cash} in the bank, the fans are at {fans}/100 and the record is {record}.", 'Your next match is match {next} of the season. Everything is ready for you to review.'],
      win: ['Great result last time: {last}. The phones have not stopped ringing.'], loss: ['After {last}, the press want a comment. I held them off for now.'], first: ['First match of the season is coming up. The board is watching.'] },
    choices: [{ label: 'Show me the season', reaction: 'nod', reply: 'Here is the season overview.', action: { panel: 'season' } },
      { label: 'Open the finances', reaction: 'nod', reply: 'Pulling up the latest figures.', action: { panel: 'finance' } },
      { label: 'Thanks, Maya', reaction: 'wave', reply: 'Any time.' }] },
  { id: 'cfo', persona: 'Careful, numbers-first finance director; explains money in plain words and warns against overspending.', name: 'Daniel Reyes', role: 'Finance director', avatar: 'business',
    outfit: { jacket: 0x1d2430, shirt: 0xdfe6ee, pants: 0x1d2430 }, home: { room: 'owner-office' }, routine: 'wander', idle: ['Idle_Loop', 'phone'],
    lines: { rich: ['We are sitting on {cash}. That is room to invest, but spend it where the fans will feel it.'], broke: ['Cash is down to {cash}. I would hold off on big projects for now.'],
      any: ['Tickets are {ticket} and food is {food}. Every match day adds up.', 'The record is {record}. Results and revenue move together.'] },
    choices: [{ label: 'Walk me through the numbers', reaction: 'nod', reply: 'Here is the full report.', action: { panel: 'finance' } },
      { label: 'Ticket prices?', reaction: 'nod', reply: 'Let us look at the ticketing.', action: { panel: 'tickets' } },
      { label: 'Good work', reaction: 'clap', reply: 'Thank you.' }] },
  { id: 'capt', persona: 'Club captain and midfielder, 29, loud in the dressing room, protective of the younger players.', name: 'Leo Marsh', role: 'Club captain', avatar: 'home', number: 7, home: { room: 'locker-room' }, idle: ['Idle_Talking_Loop', 'Idle_Loop'],
    lines: { win: ['Did you see that last one? {last}! The lads are flying.'], loss: ['{last}. We owe the fans one. We will be ready.'], any: ['The squad is focused, boss.'] },
    choices: [{ label: 'Go win it', reaction: 'cheer', reply: 'You got it!' }, { label: 'Keep calm out there', reaction: 'nod' }, { label: 'See you after', reaction: 'leave' }] },
  { id: 'striker', persona: 'Confident young striker who loves the crowd and talks about goals and celebrations.', name: 'Sami Haddad', role: 'Striker', avatar: 'home', number: 10, home: { room: 'locker-room' }, idle: ['phone', 'Idle_Loop'],
    lines: { any: ['I want goals today. Two at least.', 'The crowd gives me wings.'] },
    choices: [{ label: 'Score one for me', reaction: 'cheer' }, { label: 'Selfie for the club page?', reaction: 'selfie' }, { label: 'Carry on', reaction: 'leave' }] },
  { id: 'defender', persona: 'Quiet, dependable centre-back who cares about clean sheets and organisation.', name: 'Tom Ivers', role: 'Defender', avatar: 'home', number: 4, home: { room: 'locker-room' }, idle: ['Idle_Talking_Loop'],
    lines: { any: ['Clean sheet, that is the plan.'] }, choices: [{ label: 'Lock it down', reaction: 'clap' }, { label: 'Good luck', reaction: 'nod' }] },
  { id: 'physio', persona: 'Head physio; calm and precise about injuries, fitness, recovery and training load.', name: 'Ana Duarte', role: 'Physio', avatar: 'physio', female: true, home: { room: 'locker-room' }, routine: 'wander', idle: ['Idle_Loop', 'phone'],
    lines: { any: ['Everyone is fit and strapped. Training load is under control.', 'Recovery sessions are paying off.'] },
    choices: [{ label: 'Keep them healthy', reaction: 'nod' }, { label: 'Show me the training', reaction: 'nod', action: { panel: 'training' } }, { label: 'Thanks', reaction: 'wave' }] },
  { id: 'reporter1', persona: 'Local sports reporter chasing a quote; polite but pushes for a headline.', name: 'Chris Vale', role: 'Reporter', avatar: 'reporter', home: { room: 'media-center' }, routine: 'wander', idle: ['phone', 'Idle_Talking_Loop'],
    lines: { win: ['A quick word on {last}?'], loss: ['Fans are asking questions after {last}. Comment?'], any: ['The record stands at {record}. Where does the club go from here?'] },
    choices: [{ label: 'We are building something', reaction: 'nod', reply: 'Great quote, thanks.' }, { label: 'No comment', reaction: 'leave' }, { label: 'Photo?', reaction: 'selfie' }] },
  { id: 'reporter2', persona: "Reporter who writes about fans and the club's community side; asks thoughtful questions.", name: 'Nadia Kerr', role: 'Reporter', avatar: 'reporter', female: true, home: { room: 'media-center' }, routine: 'wander', idle: ['Idle_Loop', 'phone'],
    lines: { any: ['Fan mood is {fans}/100. Is that where you want it?'] },
    choices: [{ label: 'It will go up', reaction: 'nod' }, { label: 'Ask me after the match', reaction: 'leave' }] },
  { id: 'vip1', persona: 'Retired businessman and long-time season-ticket holder in the suites; old-fashioned and generous.', name: 'Harold Finch', role: 'VIP guest', avatar: 'guest', home: { room: 'suites' }, routine: 'wander', idle: ['Idle_Talking_Loop', 'phone'],
    lines: { any: ['Wonderful view from up here. {club} is a fine club.'], rich: ['I hear the books look healthy. Impressive.'] },
    choices: [{ label: 'Enjoy the match', reaction: 'wave' }, { label: 'Suite upgrades?', reaction: 'nod', action: { panel: 'suites' } }, { label: 'Cheers', reaction: 'cheer' }] },
  { id: 'vip2', persona: 'Art gallery owner invited to the suites; enjoys the hospitality more than the tactics.', name: 'Celia Moreau', role: 'VIP guest', avatar: 'guest', female: true, home: { room: 'suites' }, routine: 'wander', idle: ['Idle_Talking_Loop', 'Idle_Loop'],
    lines: { any: ['The catering is lovely today.'] }, choices: [{ label: 'Glad to hear', reaction: 'nod' }, { label: 'Photo with the owner?', reaction: 'selfie' }] },
  { id: 'vip3', persona: 'Marketing director of a club sponsor; talks about brand exposure and partnerships.', name: 'Raj Patel', role: 'Sponsor guest', avatar: 'guest', home: { room: 'suites' }, routine: 'wander', idle: ['phone', 'Idle_Loop'],
    lines: { any: ['Our brand looks great on the boards.'] }, choices: [{ label: 'Partners for years', reaction: 'clap' }, { label: 'Sponsorship talk', reaction: 'nod', action: { panel: 'sponsorship' } }] },

  // archetypes for the concourse and district crowds (anonymous)
  { id: 'fan', persona: 'A regular supporter who has watched the club for years; emotional about results and prices.', name: '', role: 'Fan', avatar: 'fan', home: { archetype: 'fan' },
    lines: { win: ['What a win! {last}!', 'Up the club! {last}, get in!'], loss: ['{last}... we need better than that.', 'Tough one. Still here every week though.'],
      happy: ['Best atmosphere in years.'], unhappy: ['{ticket} for a ticket is steep for what we are watching.', 'Food at {food} a go? Come on.'], first: ['Can not wait for the season to start!'], any: ['The record is {record}. Not bad, not bad.'] },
    choices: [{ label: 'Selfie?', reaction: 'selfie', reply: 'Yes! My mates will never believe it.' }, { label: 'Thanks for coming', reaction: 'cheer' }, { label: 'Enjoy the day', reaction: 'wave' }] },
  { id: 'visitor', persona: 'A first-time visitor to the stadium district, curious and impressed.', name: '', role: 'Visitor', avatar: 'pedestrian', home: { archetype: 'visitor' },
    lines: { any: ['Lovely stadium. Is it always this busy?', 'I came for the food, staying for the match.'] },
    choices: [{ label: 'Welcome', reaction: 'wave' }, { label: 'Autograph?', reaction: 'nod', reply: 'Oh, sure, here.' }, { label: 'Have a good one', reaction: 'leave' }] },
  { id: 'server', persona: 'Friendly food-counter worker at the stadium concourse; talks about the menu and the match-day rush.', name: '', role: 'Counter staff', avatar: 'vendor', home: { archetype: 'server' },
    lines: { any: ['Hi! What can I get you? Food is {food} today.', 'Busy day. The usual?'] },
    choices: [{ label: 'A hot dog, please', reaction: 'serve', reply: 'Here you go. On the house for the owner.' }, { label: 'A coffee', reaction: 'serve', reply: 'Fresh pot, enjoy.' },
      { label: 'Prices look right?', reaction: 'nod', reply: 'Let us check the menu.', action: { panel: 'concessions' } }] },
];
export const byId = id => ROSTER.find(e => e.id === id) || null;
export const inRoom = room => ROSTER.filter(e => e.home && e.home.room === room);
export const archetype = a => ROSTER.find(e => e.home && e.home.archetype === a) || null;
