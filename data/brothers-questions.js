/*
 * Brothers… or not Brothers?: is the band really related?
 * Each line: [band, word, answer, fact, options]
 *   word    what the name suggests: 'brothers', 'sisters', 'family', 'twins', 'married',
 *           'brother and sister', 'mothers'. The buttons are "Brothers" / "Not brothers" / "Some of them".
 *   answer  'yes' (all of them), 'no' (none of them) or 'some' (only some of them).
 *   fact    read out and shown after the answer.
 *   options { duo: true } for a pair (no "Some of them" button),
 *           { artist: '...' } when the band is spelt differently on the hit list.
 * After the answer, a hit by the band plays if it's in the music folder (js/quizsongs.js).
 */
const BROTHERS_QUIZ = [
  // ---- Brothers ----
  ['The Righteous Brothers', 'brothers', 'no', "Bill Medley and Bobby Hatfield weren't related. A fan called them 'righteous brothers' and the name stuck.", { duo: true }],
  ['The Walker Brothers', 'brothers', 'no', 'Scott Engel, John Maus and Gary Leeds were three Americans, none of them called Walker.'],
  ['The Everly Brothers', 'brothers', 'yes', 'Don and Phil Everly were real brothers, and famous for not getting on.', { duo: true }],
  ['The Chemical Brothers', 'brothers', 'no', 'Tom Rowlands and Ed Simons met at Manchester University. They started out as the Dust Brothers.', { duo: true }],
  ['The Blues Brothers', 'brothers', 'no', "Jake and Elwood were John Belushi and Dan Aykroyd, who weren't related.", { duo: true }],
  ['The Doobie Brothers', 'brothers', 'no', "Not a brother among them. 'Doobie' was slang for something they liked to smoke."],
  ['The Allman Brothers Band', 'brothers', 'some', 'Duane and Gregg Allman were brothers. The rest of the band were not.'],
  ['The Bee Gees', 'brothers', 'yes', 'Barry, Robin and Maurice Gibb were brothers, born on the Isle of Man.'],
  ['The Jackson 5', 'brothers', 'yes', 'Jackie, Tito, Jermaine, Marlon and Michael were all Jackson brothers.'],
  ['The Osmonds', 'brothers', 'yes', 'Alan, Wayne, Merrill, Jay and Donny were all Osmond brothers. Little Jimmy was another one.'],
  ['Jonas Brothers', 'brothers', 'yes', 'Kevin, Joe and Nick Jonas are real brothers.'],
  ['The Brothers Johnson', 'brothers', 'yes', 'George and Louis Johnson were real brothers.', { duo: true }],
  ['The Neville Brothers', 'brothers', 'yes', 'Art, Charles, Aaron and Cyril Neville were brothers from New Orleans.'],
  ['Bros', 'brothers', 'some', 'Matt and Luke Goss are twins. Craig Logan, the third one, is not related.'],
  ['Brother Beyond', 'brothers', 'no', 'Nathan Moore and the rest of the band were not related.'],
  ['Brotherhood of Man', 'brothers', 'no', "The Eurovision-winning line-up was two men and two women, and the men weren't brothers."],
  ['The Ramones', 'brothers', 'no', "Joey, Johnny, Dee Dee and Tommy all took the surname Ramone, but weren't related."],
  ['The Allisons', 'brothers', 'no', "Billed as brothers for Eurovision in 1961, John Alford and Bob Day weren't related.", { duo: true }],
  ['The Statler Brothers', 'brothers', 'some', 'Harold and Don Reid were brothers. The others were not, and none of them were called Statler.'],
  ['The Isley Brothers', 'brothers', 'yes', "O'Kelly, Rudolph and Ronald Isley were brothers. Younger brothers Ernie and Marvin joined later, with their brother-in-law Chris Jasper."],
  ['The Bellamy Brothers', 'brothers', 'yes', 'David and Howard Bellamy are real brothers.', { duo: true }],
  ['Big Brother and the Holding Company', 'brothers', 'no', "Janis Joplin's band. Not a brother among them."],
  // ---- Sisters ----
  ['Scissor Sisters', 'sisters', 'no', "Not sisters, and not all women: Jake Shears and Ana Matronic weren't related."],
  ['The Pointer Sisters', 'sisters', 'yes', 'Ruth, Anita, Bonnie and June Pointer were real sisters.'],
  ['Sister Sledge', 'sisters', 'yes', 'Debbie, Joni, Kim and Kathy Sledge are real sisters.'],
  ['The Andrews Sisters', 'sisters', 'yes', 'LaVerne, Maxene and Patty Andrews were real sisters.'],
  ['Shakespears Sister', 'sisters', 'no', "Siobhan Fahey and Marcella Detroit weren't sisters, and neither is related to Shakespeare. The name comes from a Smiths song.", { duo: true, artist: "Shakespear's Sister" }],
  ['The Nolans', 'sisters', 'yes', 'The Nolans were all sisters, from a family of eight children.'],
  ['The Beverley Sisters', 'sisters', 'yes', 'Joy, Teddie and Babs were real sisters. Teddie and Babs were twins.'],
  ['The Kaye Sisters', 'sisters', 'no', "The 1950s and 60s trio weren't related, and none of them were called Kaye."],
  ['The Sisters of Mercy', 'sisters', 'no', "Andrew Eldritch's goth band were not sisters, or related at all."],
  ['Swing Out Sister', 'sisters', 'no', "Corinne Drewery, Andy Connell and Martin Jackson weren't related, and two of them are men."],
  ['Twisted Sister', 'sisters', 'no', "Dee Snider and the rest of the heavy metal band weren't related, or sisters."],
  ['The McGuire Sisters', 'sisters', 'yes', 'Christine, Dorothy and Phyllis McGuire were real sisters.'],
  // ---- Family ----
  ['Sly and the Family Stone', 'family', 'some', 'Sly, his brother Freddie and sister Rose were Stones. The rest of the band were not.', { artist: 'Sly & the Family Stone' }],
  ['The Partridge Family', 'family', 'some', 'A TV family. But Shirley Jones, the mum, really was David Cassidy\'s stepmother.'],
  ['The Corrs', 'family', 'yes', 'Andrea, Sharon, Caroline and Jim Corr are three sisters and their brother.'],
  ['Mumford & Sons', 'family', 'no', "Marcus Mumford's bandmates aren't his sons, or related to him at all."],
  ['Family', 'family', 'no', "The 60s and 70s rock band led by Roger Chapman weren't related."],
  ['The Family', 'family', 'no', "Prince put this band together in 1985. They weren't related, and they recorded 'Nothing Compares 2 U' before Sinéad O'Connor."],
  ['The Family Stand', 'family', 'no', "Peter Lord, V. Jeffrey Smith and Sandra St. Victor, of 'Ghetto Heaven', weren't related."],
  ['Family Force 5', 'family', 'some', 'Solomon, Joshua and Jacob Olds are brothers. The other two are not related.'],
  ['The Cowsills', 'family', 'yes', 'Brothers, their sister and their mum, Barbara. The Partridge Family was based on them.'],
  ['The Carter Family', 'family', 'yes', "A.P. Carter, his wife Sara, and Sara's cousin Maybelle, who married A.P.'s brother."],
  // ---- Twins ----
  ['Thompson Twins', 'twins', 'no', "Not twins, not related and none of them called Thompson. The name came from Tintin."],
  ['Cocteau Twins', 'twins', 'no', 'Elizabeth Fraser, Robin Guthrie and Simon Raymonde: not twins, and not related. The name came from a Simple Minds song.'],
  ['The Mothers of Invention', 'mothers', 'no', "Frank Zappa's band were all men. Not a mother among them."],
  // ---- Couples ----
  ['The Carpenters', 'brother and sister', 'yes', 'Karen and Richard Carpenter were brother and sister.', { duo: true, artist: 'Carpenters' }],
  ['The Mamas & the Papas', 'married', 'some', 'John and Michelle Phillips were married. Cass Elliot and Denny Doherty were not.'],
];
