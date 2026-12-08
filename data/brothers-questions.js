/*
 * Brothers Not Brothers: is the band really related?
 * Each line: [band, word, answer, fact, options]
 *   word    what the name suggests: 'brothers', 'sisters', 'family', 'twins', 'married',
 *           'brother and sister'. The buttons are "Brothers" / "Not brothers" / "Some of them".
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
  ['The Jackson 5', 'brothers', 'yes', 'Jackie, Tito, Jermaine, Marlon and Michael were all Jackson brothers.'],
  ['The Osmonds', 'brothers', 'yes', 'Alan, Wayne, Merrill, Jay and Donny were all Osmond brothers. Little Jimmy was another one.'],
  ['The Bee Gees', 'brothers', 'yes', 'Barry, Robin and Maurice Gibb were brothers, born on the Isle of Man.'],
  ['Jonas Brothers', 'brothers', 'yes', 'Kevin, Joe and Nick Jonas are real brothers.'],
  ['Hanson', 'brothers', 'yes', 'Isaac, Taylor and Zac Hanson are brothers. Zac was 11 when MMMBop was a hit.'],
  ['The Brothers Johnson', 'brothers', 'yes', 'George and Louis Johnson were real brothers.', { duo: true }],
  ['The Neville Brothers', 'brothers', 'yes', 'Art, Charles, Aaron and Cyril Neville were brothers from New Orleans.'],
  ['Hue and Cry', 'brothers', 'yes', 'Pat and Greg Kane are brothers from Coatbridge.', { duo: true }],
  ['Sparks', 'brothers', 'yes', 'Ron and Russell Mael are brothers. Ron is the one with the moustache.', { duo: true }],
  ['Bros', 'brothers', 'some', 'Matt and Luke Goss are twins. Craig Logan, the third one, is not related.'],
  ['Brother Beyond', 'brothers', 'no', 'Nathan Moore and the rest of the band were not related.'],
  ['Brotherhood of Man', 'brothers', 'no', "The Eurovision-winning line-up was two men and two women, and the men weren't brothers."],
  ['The Ramones', 'brothers', 'no', "Joey, Johnny, Dee Dee and Tommy all took the surname Ramone, but weren't related."],
  ['The Allisons', 'brothers', 'no', "Billed as brothers for Eurovision in 1961, John Alford and Bob Day weren't related.", { duo: true }],
  ['The Statler Brothers', 'brothers', 'some', 'Harold and Don Reid were brothers. The others were not, and none of them were called Statler.'],
  ['Kings of Leon', 'brothers', 'some', 'Caleb, Nathan and Jared Followill are brothers. Matthew Followill is their cousin.'],
  ['The Beach Boys', 'brothers', 'some', 'Brian, Dennis and Carl Wilson were brothers. Mike Love was their cousin, and Al Jardine was not related.'],
  ['Oasis', 'brothers', 'some', 'Liam and Noel Gallagher are brothers, as everyone knows. The rest of the band are not.'],
  ['The Kinks', 'brothers', 'some', 'Ray and Dave Davies are brothers, and fought like it.'],
  ['Spandau Ballet', 'brothers', 'some', 'Gary and Martin Kemp are brothers. Tony Hadley and the others are not.'],
  ['AC/DC', 'brothers', 'some', 'Malcolm and Angus Young were brothers. Their nephew Stevie later took over from Malcolm.'],
  ['Van Halen', 'brothers', 'some', "Eddie and Alex Van Halen were brothers. The singers weren't related, but Eddie's son Wolfgang later played bass."],
  ['INXS', 'brothers', 'some', 'Andrew, Jon and Tim Farriss are brothers. Michael Hutchence was not related.'],
  // ---- Sisters ----
  ['Scissor Sisters', 'sisters', 'no', "Not sisters, and not all women: Jake Shears and Ana Matronic weren't related."],
  ['The Pointer Sisters', 'sisters', 'yes', 'Ruth, Anita, Bonnie and June Pointer were real sisters.'],
  ['Sister Sledge', 'sisters', 'yes', 'Debbie, Joni, Kim and Kathy Sledge are real sisters.'],
  ['The Andrews Sisters', 'sisters', 'yes', 'LaVerne, Maxene and Patty Andrews were real sisters.'],
  ['Shakespears Sister', 'sisters', 'no', "Siobhan Fahey and Marcella Detroit weren't related. The name comes from a Smiths song.", { duo: true, artist: "Shakespear's Sister" }],
  ['The Nolans', 'sisters', 'yes', 'The Nolans were all sisters, from a family of eight children.'],
  ['The Beverley Sisters', 'sisters', 'yes', 'Joy, Teddie and Babs were real sisters. Teddie and Babs were twins.'],
  ['The Kaye Sisters', 'sisters', 'no', "The 1950s and 60s trio weren't related, and none of them were called Kaye."],
  ['All Saints', 'sisters', 'some', 'Nicole and Natalie Appleton are sisters. Shaznay Lewis and Melanie Blatt are not.'],
  ['B*Witched', 'sisters', 'some', 'Edele and Keavy Lynch are twins. The other two are not related.'],
  ['The Ronettes', 'sisters', 'some', 'Ronnie and Estelle Bennett were sisters. Nedra Talley was their cousin.'],
  ['Heart', 'sisters', 'some', 'Ann and Nancy Wilson are sisters. The rest of the band are not.'],
  ['Mel & Kim', 'sisters', 'yes', 'Mel and Kim Appleby were sisters.', { duo: true }],
  ['Haim', 'sisters', 'yes', 'Este, Danielle and Alana Haim are sisters.'],
  ['The Sisters of Mercy', 'sisters', 'no', "Andrew Eldritch's goth band were not sisters, or related at all."],
  // ---- Family ----
  ['Sly and the Family Stone', 'family', 'some', 'Sly, his brother Freddie and sister Rose were Stones. The rest of the band were not.', { artist: 'Sly & the Family Stone' }],
  ['The Partridge Family', 'family', 'some', 'A TV family. But Shirley Jones, the mum, really was David Cassidy\'s stepmother.'],
  ['Five Star', 'family', 'yes', 'Stedman, Lorraine, Denise, Doris and Delroy Pearson were all brothers and sisters.'],
  ['The Corrs', 'family', 'yes', 'Andrea, Sharon, Caroline and Jim Corr are three sisters and their brother.'],
  ['Mumford & Sons', 'family', 'no', "Marcus Mumford's bandmates aren't his sons, or related to him at all."],
  // ---- Twins ----
  ['Thompson Twins', 'twins', 'no', "Not twins, not related and none of them called Thompson. The name came from Tintin."],
  ['The Cheeky Girls', 'twins', 'yes', 'Gabriela and Monica Irimia really are twins.', { duo: true }],
  ['Jedward', 'twins', 'yes', 'John and Edward Grimes really are twins.', { duo: true }],
  ['The Proclaimers', 'twins', 'yes', 'Craig and Charlie Reid are identical twins.', { duo: true }],
  // ---- Couples ----
  ['The White Stripes', 'brother and sister', 'no', 'Jack and Meg White said they were brother and sister, but they had been married.', { duo: true }],
  ['The Carpenters', 'brother and sister', 'yes', 'Karen and Richard Carpenter were brother and sister.', { duo: true, artist: 'Carpenters' }],
  ['Donny & Marie', 'brother and sister', 'yes', 'Donny and Marie Osmond are brother and sister.', { duo: true }],
  ['Sonny & Cher', 'married', 'yes', 'Sonny Bono and Cher were married, and divorced in 1975.', { duo: true }],
  ['Ike & Tina Turner', 'married', 'yes', 'Ike and Tina Turner married in 1962. She left him in 1976.', { duo: true }],
  ['Eurythmics', 'married', 'no', 'Annie Lennox and Dave Stewart were a couple before Eurythmics, but never married.', { duo: true }],
  ['Captain & Tennille', 'married', 'yes', 'Daryl Dragon and Toni Tennille married in 1975.', { duo: true }],
  ['ABBA', 'married', 'yes', 'Björn and Agnetha, and Benny and Frida, were two married couples. Both marriages ended.'],
  ['Fleetwood Mac', 'married', 'some', 'John and Christine McVie were married. Stevie Nicks and Lindsey Buckingham were a couple, but never married.'],
  ['The Mamas & the Papas', 'married', 'some', 'John and Michelle Phillips were married. Cass Elliot and Denny Doherty were not.'],
];
