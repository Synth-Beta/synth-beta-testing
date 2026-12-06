export const YEAR = 2026;
/** Dec 7, 2026 10:00 America/New_York (EST) as UTC — campaign snapshot cutoff. */
export const SNAPSHOT_CUTOFF_UTC = new Date(`${YEAR}-12-07T15:00:00.000Z`);
export const SNAPSHOT_CUTOFF_YMD = SNAPSHOT_CUTOFF_UTC.toISOString().slice(0, 10);
export const personalities = {
 rail: { name: 'The Rail Rider', tagline: 'As close to the music as possible.', description: 'You came for the feeling of being right there when the room erupts. The closer to the stage, the better.', goal: 'Catch a favorite artist from a new vantage point.', icon: '↟' },
 festival: { name: 'The Festival Hopper', tagline: 'One lineup. Endless possibilities.', description: 'You love a full day of music, unexpected discoveries and the freedom to follow whatever sounds good.', goal: 'Explore a festival lineup outside your usual rotation.', icon: '✳' },
 scholar: { name: 'The Setlist Scholar', tagline: 'Every song tells a story.', description: 'You notice the deep cuts, remember the transitions and love comparing one night to the next.', goal: 'Log the setlist highlights from your next show.', icon: '≋' },
 explorer: { name: 'The Venue Explorer', tagline: 'Half the fun is where it happens.', description: 'A new room, a new city or an intimate stage can make a familiar artist feel completely different.', goal: 'Visit a venue you have never been to.', icon: '◎' },
 spontaneous: { name: 'The Spontaneous Ticket Buyer', tagline: 'Tonight sounds like a good night.', description: 'You follow the music wherever the evening takes you. Some of your favorite nights start with a last-minute plan.', goal: 'Discover a show by an artist new to you.', icon: '↗' }
} as const;
export type Personality = keyof typeof personalities;
export type Question = {prompt:string; options:{label:string; type:Personality}[]};
const q = (prompt:string, options:[Personality,string][]):Question => ({prompt,options:options.map(([type,label])=>({type,label}))});
export const questions = [
 q('You just got through the doors. Where are you headed?', [['rail','As close to the stage as I can get'],['explorer','Around the room to find the best spot'],['scholar','Somewhere I can hear every detail'],['spontaneous','Wherever my friends end up'],['festival','To check out the other stage or opener']]),
 q('What makes you buy a ticket?', [['festival','A lineup full of artists I want to explore'],['scholar','A tour with a promising setlist'],['spontaneous','A free evening and a good recommendation'],['rail','An artist I need to experience up close'],['explorer','A venue I have always wanted to visit']]),
 q('What are you talking about on the way home?', [['scholar','That one unexpected song'],['rail','The moment the whole crowd erupted'],['explorer','How incredible the room sounded'],['festival','The new artist I discovered'],['spontaneous','How glad I am that I decided to go']]),
 q('You have a free weekend. What sounds best?', [['explorer','A show in a city I have never visited'],['festival','A weekend of bouncing between stages'],['rail','Two nights of my favorite artist'],['spontaneous','Seeing what tickets are available that day'],['scholar','A special anniversary or full-album show']]),
 q('What is your favorite thing to save after a show?', [['spontaneous','A candid photo with the people I went with'],['scholar','The setlist and a few notes'],['festival','Names of artists I discovered'],['explorer','A photo of the venue'],['rail','A clip of my favorite moment']]),
 q('What would make 2027 an unforgettable concert year?', [['rail','Finally seeing my favorite artist up close'],['spontaneous','Saying yes to more unexpected nights'],['explorer','Checking off iconic venues'],['scholar','Hearing a song I have been chasing for years'],['festival','Finding a whole new favorite scene']]),
 q('The encore ends. What is your first instinct?', [['festival','Look up the opener or another artist from the lineup'],['explorer','See what else is coming to this venue'],['spontaneous','Ask everyone what we are doing next'],['scholar','Compare tonight’s setlist with the last show'],['rail','Take in the room for one more moment']])
];
export function score(answers:Record<number,Personality>):Personality|null {
 if (!questions.every((q,i)=>q.options.some(o=>o.type===answers[i]))) return null;
 const scores = Object.fromEntries(Object.keys(personalities).map(k=>[k,0])) as Record<Personality,number>;
 questions.forEach((_,i)=>scores[answers[i]]++);
 // Most recent answer among tied leaders resolves ties; final question is a concert-specific instinct.
 const max=Math.max(...Object.values(scores));
 for(let i=questions.length-1;i>=0;i--) if(scores[answers[i]]===max) return answers[i];
 return null;
}
export type RankedItem={id:string;label:string;imageUrl?:string};
// Public response deliberately contains no underlying counts, percentages or denominators.
export type Community={artists:RankedItem[];genres:RankedItem[];peakMonth?:string; venues?:RankedItem[]};
const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
/** Drop anything beyond public ranking fields before client use. */
export function sanitizeCommunityForClient(community:Community):Community{
  const clean=(items:RankedItem[]=[])=>items.slice(0,5).map(({id,label,imageUrl})=>imageUrl?{id:String(id),label:String(label),imageUrl:String(imageUrl)}:{id:String(id),label:String(label)});
  const out:Community={artists:clean(community.artists),genres:clean(community.genres)};
  if(community.venues?.length) out.venues=clean(community.venues);
  if(community.peakMonth && MONTH_NAMES.includes(community.peakMonth)) out.peakMonth=community.peakMonth;
  return out;
}
export type Personal={shows:number;artists:RankedItem[];venues?:RankedItem[]};
export type Slide={id:string;eyebrow:string;title:string;body?:string;items?:RankedItem[];big?:string;theme:'pink'|'black'|'light';kind?:'quiz'|'bucket'|'end'};
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
export function buildSlides(c:Community,p?:Personal):Slide[]{
 const slides:Slide[]=[{id:'intro',eyebrow:'SYNTH REWIND 2026',title:'2026 sounded pretty good live.',body:'Here’s what defined the year in live music on Synth.',theme:'pink'}];
 if(p && Number.isSafeInteger(p.shows)&&p.shows>0){
 slides.push({id:'personal-shows',eyebrow:'YOUR YEAR ON SYNTH',title:'You made time for live music.',big:String(p.shows),body:'Shows you logged in 2026.',theme:'black'});
 if(p.artists.length)slides.push({id:'personal-artists',eyebrow:'YOUR FAVORITES',title:'Your most-seen artists.',items:p.artists.slice(0,5),theme:'light'});
 }
 if(c.artists.length)slides.push({id:'artists',eyebrow:'THE FAN FAVORITES',title:'The artists we couldn’t get enough of.',items:c.artists.slice(0,5),body:'Most-seen artists in the Synth community.',theme:'black'});
 if(c.genres.length)slides.push({id:'genres',eyebrow:'THE SOUND OF 2026',title:'Our year had a sound.',items:c.genres.slice(0,5),body:'Popular genres in the Synth community.',theme:'light'});
 if(c.peakMonth && months.includes(c.peakMonth))slides.push({id:'month',eyebrow:'CONCERT SEASON',title:'One month stood out.',big:c.peakMonth.toUpperCase()+'.',body:'Synth’s busiest concert month of 2026 so far.',theme:'black'});
 if(c.venues?.length)slides.push({id:'venues',eyebrow:'THE ROOMS WE LOVED',title:'Worth the trip.',items:c.venues.slice(0,5),body:'Popular venues in the Synth community.',theme:'light'});
 slides.push({id:'quiz',eyebrow:'YOUR CONCERT PERSONALITY',title:'What kind of concertgoer are you?',body:'Seven quick questions. One very you result.',theme:'pink',kind:'quiz'}, {id:'bucket',eyebrow:'2027 PREDICTIONS',title:'Who’s on your must-see list?',body:'Build your concert bucket list for 2027.',theme:'light',kind:'bucket'}, {id:'end',eyebrow:'THE NEXT CHAPTER',title:'Your 2027 Rewind starts now.',body:'More shows. More memories. More reasons to go out on a Tuesday.',theme:'black',kind:'end'});
 return slides;
}
