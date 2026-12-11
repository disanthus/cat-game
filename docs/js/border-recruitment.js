"use strict";

window.BorderRecruitment = (() => {
    const BORDER_ROUTES = new Set(["pinewood", "ruins"]);
    const ENCOUNTER_CHANCE = .08;
    const REQUIRED_SCORE = 4;

    const approaches = {
        wary: ["space", "belonging", 'The stranger keeps one paw pointed toward the trees. "Could I come and see for myself first?"'],
        patient: ["space", "belonging", 'The stranger settles on a flat stone. "I’d like some time to hear how things work."'],
        observant: ["space", "purpose", 'The stranger looks at each cat on the patrol, studying them in turn. "Hm...I’d like to see what your camp is like before I decide."'],
        gentle: ["belonging", "space", 'The stranger sidles over, moving out of the way of a scuttling bug, then returns {visitor:possessive} eyes to the patrolling cats. In a soft voice, {visitor} says, "Who looks after the cats who can’t hunt?"'],
        helpful: ["belonging", "purpose", 'The stranger moves {visitor:possessive} paw aside, revealing fresh-kill caught for the Clan. "Is there anyone in your camp who could use this? I can always catch another for myself."'],
        loyal: ["belonging", "purpose", 'The stranger studies the patrol walking shoulder to shoulder. "Do you always look after one another like that?"'],
        playful: ["belonging", "space", 'The stranger bats a dry leaf into the air. "Do cats in your Clan ever have time for a game?"'],
        ambitious: ["purpose", "belonging", 'The stranger straightens up. "Who gets trusted with the hardest work?"'],
        bold: ["purpose", "belonging", 'The stranger steps forward to meet the patrol. "Where’s the hardest route on your territory?"'],
        proud: ["purpose", "space", '{visitor} lifts {visitor:possessive} chin. "I’ve done well enough on my own. Would your Clan value what I already know?"'],
        curious: ["purpose", "space", 'The stranger cranes their neck toward the ridge. "What’s beyond there? Could you show me how you cross it?"'],
        stubborn: ["purpose", "space", '{visitor} digs {visitor:possessive} claws into the dirt. "If I take on work, I want a say in how I do it."']
    };

    const exchanges = [
        [
            ["space", "Come see camp. You can take some time to decide."],
            ["belonging", "There’s a place for you by the prey pile. Come share a meal with us."],
            ["purpose", "Tell us what you’re good at. We could put those skills to work."]
        ],
        [
            ["purpose", "You can earn more responsibility as we get to know what you can do."],
            ["space", "We’ll go over what’s expected so you know what you’re agreeing to."],
            ["belonging", "We share the work and help each other when a cat can’t manage alone."]
        ],
        [
            ["belonging", "I’ll introduce you to the cats you’ll be sharing a den with."],
            ["purpose", "I’ll show you a route and a job you can try on your first day."],
            ["space", "I’ll walk you through camp. You can ask questions as we go."]
        ]
    ];
    const reactions = {
        2: "{visitor} leans closer.",
        1: "{visitor} gives a small nod.",
        "-1": "{visitor} shifts back a step."
    };

    function preference(cat) {
        const primary = approaches[cat.personality] ?? approaches.wary;
        const secondary = approaches[cat.secondaryPersonality]?.[0];
        return [primary[0], secondary && secondary !== primary[0] ? secondary : primary[1], primary[2]];
    }

    function conversation(visitor, origin, foundByPatrol) {
        const [favorite, acceptable, opening] = preference(visitor);
        const dialogue = {
            start: {
                speaker: "visitor",
                decisionMaker: "actor",
                text: foundByPatrol
                    ? `A patrol tells {actor} about a ${origin} waiting at the Clan border. {actor} goes to meet the stranger.`
                    : `{actor} spots a ${origin} wandering alongside the Clan border. The stranger pauses just beyond the scent line.`,
                choices: [
                    { text: "Talk about joining the Clan", next: "exchange-0-0-0" },
                    { id: "leave", text: "Let the stranger go" }
                ]
            },
            join: {
                speaker: "visitor",
                text: '"I think I could make a home here. I’ll come with you."',
                id: "join"
            },
            decline: {
                speaker: "visitor",
                text: '"I’ll keep to my own path. Thank you for hearing me out."',
                id: "decline"
            }
        };
        const prompts = [opening, '"What would the Clan ask of me?"', '"What would we do first if I came with you?"'];

        function exchange(round, score, reaction) {
            if (round === exchanges.length) return score >= REQUIRED_SCORE ? "join" : "decline";
            const id = `exchange-${round}-${score}-${reaction}`;
            if (dialogue[id]) return id;
            dialogue[id] = {
                speaker: "visitor",
                decisionMaker: "actor",
                text: round === 0 ? prompts[round] : `${reactions[reaction]} ${prompts[round]}`,
                choices: exchanges[round].map(([approach, text]) => {
                    const points = approach === favorite ? 2 : approach === acceptable ? 1 : -1;
                    return { text, next: exchange(round + 1, score + points, points) };
                })
            };
            return id;
        }

        exchange(0, 0, 0);
        return { title: "A Stranger at the Border", dialogue };
    }

    function recoveryChance(population) {
        return population < 5 ? Math.min(.80, .05 * 2 ** (4 - population)) : 0;
    }

    return { BORDER_ROUTES, ENCOUNTER_CHANCE, conversation, recoveryChance };
})();
