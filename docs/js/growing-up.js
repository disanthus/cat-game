window.GrowingUp = (() => {
    let game;

    function initialize(dependencies) {
        game = dependencies;
    }

    const isKit = cat => cat.rank === "Kit";
    const isApprentice = cat => cat.rank === "Apprentice";
    const available = cat => cat.alive && !cat.quarantined;
    const bond = (a, b) => Relationships.relationship(a, b);
    const friendly = (a, b) => !Relationships.enmityWith(a, b) && !Relationships.enmityWith(b, a);
    const closeness = (a, b) => Math.min(bond(a, b), bond(b, a));
    const retryDay = cat => (cat.medicineTrack ? cat.medicineExam : cat.warriorExam)?.retryDay ?? 0;

    function friendFor(cat, cats, eligible, minimum = 25) {
        return cats.filter(other => other !== cat && eligible(other) && friendly(cat, other) &&
            closeness(cat, other) >= minimum).sort((a, b) => closeness(cat, b) - closeness(cat, a))[0];
    }

    function strengthen(a, b, amount) {
        Relationships.setRelationship(a, b,
            bond(a, b) + Relationships.routineBondGain(bond(a, b), amount),
            bond(b, a) + Relationships.routineBondGain(bond(b, a), amount));
    }

    function kitPromoted(cat, day) {
        cat.apprenticeMilestone = { day };
    }

    function scene(id, title, description, actor, friend, choices, npcChoice, pairCooldown) {
        return {
            participants: { actor, friend },
            event: {
                id, title, description, npcChoice, pairCooldown,
                decisionMaker: friend.id === game.getState().playerCatId ? "friend" : "actor",
                choices: choices.map(([action, text, outcome, gain, trust = 0]) => ({
                    id: action, text, outcome,
                    effects: [{ type: "growing_up", eventId: id, action, outcome, gain, trust }]
                }))
            }
        };
    }

    function nurseryVisit(actor, friend) {
        return scene("one_nest_left_empty", "One Nest Left Empty",
            "{actor}'s old nest is empty now. {friend} is still in the nursery when {actor} passes the entrance before dusk.",
            actor, friend, [
                ["visit", "Spend the evening together", "{actor} came back to the nursery after training. {friend} shifted over, and they talked until the queens called for quiet.", 3, 2],
                ["moss", "Gather fresh moss together", "{actor} and {friend} gathered moss for both dens. {friend} asked what it was like sleeping among the apprentices, and {actor} told them all about it.", 2, 1],
                ["leave", "Leave the visit for another day", "{friend} watched {actor} return to the apprentices’ den and wondered when they would have time together again.", 0]
            ], closeness(actor, friend) >= 40 || game.chance(.75) ? "visit" : "leave");
    }

    function firstNight(actor, friend) {
        const visit = friend.memories?.findLast(memory => memory.event === "one_nest_left_empty" &&
            memory.participants?.includes(actor.id));
        const stoodUp = actor.memories?.some(memory => memory.event === "game_has_rules" &&
            memory.growingUpAllyId === friend.id);
        const opening = visit?.growingUpChoice === "leave"
            ? "{actor} recognizes {friend} from the nursery, but the two haven't spent much time together since {friend} left."
            : visit ? "{friend} has kept in touch since leaving the nursery. Now {actor} is finally old enough to share the apprentices’ den."
                : stoodUp ? "{actor} spots {friend}, who once stood up for {actor:object} in the nursery, and asks to put a nest nearby."
                : "{actor} pauses in the apprentices’ den, looking for somewhere to put a new nest. {friend} notices from across the den.";
        return scene("first_night_in_den", "The First Night in the Den", opening, actor, friend, [
            ["welcome", "Make room for a nest", "{friend} shifted a nest aside and invited {actor} to sleep nearby. They whispered to each other until the moon rose high into the sky.", visit?.growingUpChoice === "leave" ? 3 : 4, 2],
            ["help", "Find some bedding together", "{friend} helped {actor} carry in fresh bedding. By the time the nests were ready, the new den felt a little less strange.", 2, 1],
            ["space", "Settle into separate nests", "{actor} and {friend} settled down in different parts of the den. There would be time to catch up another night.", 0]
        ], visit && visit.growingUpChoice !== "leave" ? "welcome" : game.chance(.8) ? "help" : "space");
    }

    function examPromise(actor, friend) {
        return scene("promise_before_exam", "The Promise Before the Exam",
            "{actor}'s exam is getting close. {friend} offers to help before the day comes.", actor, friend, [
                ["practice", "Practice together one more time", "{friend} helped {actor} run through the hardest part one more time and promised to check in after the exam.", 3, 2],
                ["wait", "Promise to wait in camp", "{friend} promised to wait in camp so {actor} would have someone familiar to come back to.", 2, 1]
            ], game.chance(.65) ? "practice" : "wait");
    }

    function mossBall(actor, friend) {
        return scene("wrecked_moss_ball", "Who Wrecked the Moss Ball?",
            "{actor} and {friend} were batting a moss ball around outside the nursery when it caught in a tangle of thorns. It was {friend}'s favorite, and now it is coming apart.",
            actor, friend, [
                ["mend", "Make a new moss ball together", "{actor} and {friend} rolled a new moss ball and tucked a soft feather into it so they would know whose it was.", 3, 2],
                ["admit", "Explain what happened", "{actor} admitted to batting the moss ball into the tangle. {friend} was still upset, but appreciated hearing what happened.", 1, 1],
                ["blame", "Let the other kit take the blame", "{actor} stayed quiet when a queen blamed {friend} for being careless. {friend} remembered that silence.", -2, -4]
            ], game.chance(.7) ? "mend" : game.chance(.8) ? "admit" : "blame", 20);
    }

    function conflict(id, title, description, participants, choices, npcChoice, pairCooldown = 28) {
        const decisionMaker = Object.keys(participants).find(role =>
            participants[role].id === game.getState().playerCatId && role !== "mentor") ?? "actor";
        return {
            participants,
            event: {
                id, title, description, npcChoice, decisionMaker, pairCooldown,
                choices: choices.map(([action, text, outcome, changes]) => ({
                    id: action, text, outcome,
                    effects: [{ type: "growing_up_conflict", id, action, outcome, changes }]
                }))
            }
        };
    }

    function gameRules(actor, friend, playmate) {
        const ally = game.getState().playerCatId === actor.id ? "actor" : "playmate";
        const excludedView = game.getState().playerCatId === friend.id;
        return conflict("game_has_rules", "The Game Has Rules",
            "{actor} and {playmate} keep changing the rules of their nursery game whenever {friend} gets close to winning.",
            { actor, friend, playmate }, [
                ["fair", "Speak up for fair rules", excludedView
                    ? "{friend} called for one set of rules for everyone. {playmate} backed {friend:object}, and all three finished the game."
                    : `{${ally}} called for one set of rules for everyone. {friend} stayed and finished the game.`, [["friend", ally, 2, 2]]],
                ["leave", excludedView ? "Ask for a different game" : "Step away and invite the excluded kit along",
                    `{${ally}} left the game with {friend}. They started a new one by the nursery entrance.`, [["friend", ally, 2, 3]]],
                ["allow", "Let the game continue", "{friend} quit after the rules changed again and remembered who kept playing.", [["friend", "actor", -3, -3], ["friend", "playmate", -1, -2]]]
            ], game.chance(.6) ? "fair" : "allow");
    }

    function secret(actor, friend, witness) {
        const lesson = isKit(friend) ? "Some kits are playing beside a puddle." : "The next swimming lesson is coming up.";
        return conflict("kept_it_secret", "You Said You’d Keep It Secret",
            `{friend} told {actor} in confidence about being afraid of deep water. Now {witness} has heard and makes a joke about it. ${lesson}`,
            { actor, friend, witness }, [
                ["apology", "Talk privately and apologize", "{actor} apologized in private for passing on the secret. {friend} appreciated being told directly, even if the joke still stung.", [["friend", "actor", -1, -2]]],
                ["practice", isKit(friend) ? "Offer to sit together by the puddle" : "Offer to practice somewhere quiet",
                    isKit(friend) ? "{actor} apologized and offered to sit with {friend} by the puddle until the others left."
                        : "{actor} apologized and offered to practice with {friend} in the shallows away from the other apprentices.", [["friend", "actor", 1, -1]]],
                ["shrug", "Brush off the joke", "{friend} walked away after {actor} brushed it off. The next time something frightened {friend:object}, {friend:subject} kept it private.", [["friend", "actor", -3, -6], ["friend", "witness", -1, -2]]]
            ], game.chance(.65) ? "apology" : "shrug", 42);
    }

    function disputedCatch(actor, friend, mentor) {
        return conflict("that_was_my_catch", "That Was My Catch",
            "{friend} flushes prey from cover and {actor} makes the catch. Back in camp, {mentor} praises {actor} for bringing it back.",
            { actor, friend, mentor }, [
                ["credit", "Give both apprentices credit", "{mentor} heard how {friend} flushed the prey and praised both apprentices. {friend} was glad the whole story came out.", [["friend", "actor", 2, 2, 2]]],
                ["quiet", "Let the praise stand", "{actor} accepted the praise without mentioning {friend}. {friend} resolved to earn {mentor}'s attention on the next outing.", [["friend", "actor", -5, -5]]]
            ], game.chance(.58) ? "credit" : "quiet");
    }

    function leftInTree(actor, friend, mentor) {
        return conflict("left_up_there", "You Left Me Up There",
            "{friend} freezes halfway down a tree during climbing practice. {actor} is the only apprentice close enough to hear the call for help.",
            { actor, friend, mentor }, [
                ["stay", "Stay and talk through the descent", "{actor} stayed close and pointed out one foothold at a time. {friend} reached the ground safely.", [["friend", "actor", 3, 4]]],
                ["fetch", "Fetch the mentor", "{actor} fetched {mentor}, who helped {friend} down. {friend} was embarrassed, but remembered who brought help.", [["friend", "actor", 1, 2]]],
                ["leave", "Finish the lesson and let the mentor handle it", "{actor} finished the lesson while {mentor} helped {friend} down. {friend} remembered waiting alone on the branch.", [["friend", "actor", -4, -5]]]
            ], game.chance(.65) ? "stay" : game.chance(.65) ? "fetch" : "leave");
    }

    function missedPromise(actor, friend) {
        return conflict("promised_to_wait", "You Promised to Wait",
            "{actor} returns from a failed exam and finds {friend} celebrating with an apprentice who passed. The spot where {friend} promised to wait is empty.",
            { actor, friend }, [
                ["talk", "Talk about the broken promise", "{friend} apologized when the two talked about what happened and sat with {actor} after the celebrations died down.", [["actor", "friend", -1, -2]]],
                ["withdraw", "Leave the conversation for another day", "{actor} went back to the den alone. The promise was still on {actor:possessive} mind at dusk.", [["actor", "friend", -3, -5]]]
            ], game.chance(.55) ? "talk" : "withdraw", 1);
    }

    function firstPatrolApart(actor, friend) {
        return conflict("first_patrol_without_me", "Your First Patrol Without Me",
            "{actor} returns from a first patrol as a warrior. {friend} is still practicing for an exam retry and stops to hear how it went.",
            { actor, friend }, [
                ["practice", "Make time to practice together", "{actor} set aside time before dusk to practice with {friend}. For a while, training felt the way it had when they were both apprentices.", [["friend", "actor", 3, 3]]],
                ["dismiss", "Move on to talk with the patrol", "{actor} brushed them off with a hasty reply, then rushed off to rejoin one of the cats they had been on a patrol with. {friend} watched them go, whiskers drooping, then returned to practicing alone.", [["friend", "actor", -2, -2]]],
                ["brag", "Boast about the patrol", "{actor} bragged about the patrol while {friend} was still practicing. {friend} took it as a challenge to earn a place on the next one.", [["friend", "actor", -4, -4]]]
            ], game.chance(.6) ? "practice" : game.chance(.65) ? "dismiss" : "brag", 1);
    }

    function findConflict(cats) {
        const { day, playerCatId } = game.getState();
        for (const actor of cats.filter(isApprentice)) {
            const pending = actor.examSupport?.missedDay;
            const friend = cats.find(cat => cat.id === actor.examSupport?.friendId);
            if (pending != null && day - pending <= 10 && friend) return missedPromise(actor, friend);
        }
        for (const actor of cats.filter(cat => cat.rank === "Warrior")) {
            const patrol = actor.firstWarriorPatrol;
            const friend = cats.find(cat => cat.id === patrol?.friendId && isApprentice(cat) && retryDay(cat) > day);
            if (friend && day - patrol.day <= 8) return firstPatrolApart(actor, friend);
        }
        if (!game.chance(.24)) return null;

        const kits = cats.filter(isKit);
        const apprentices = cats.filter(cat => isApprentice(cat) && !cat.medicineTrack);
        const stories = [];
        const add = (event, cooldown, participants, build) => {
            if (StoryEvents.areParticipantsEligible({ id: event, pairCooldown: cooldown }, participants)) stories.push(build);
        };
        const [actorKit, friendKit, playmate] = orderedGroup(kits, playerCatId);
        if (playmate) {
            add("game_has_rules", 28, [actorKit, friendKit, playmate], () => gameRules(actorKit, friendKit, playmate));
        }
        for (const group of [kits, apprentices]) {
            for (const actor of orderedGroup(group, playerCatId)) {
                const friend = friendFor(actor, group, cat => (cat.skills.swimming ?? 0) <= 3, 20);
                const witness = group.find(cat => cat !== actor && cat !== friend);
                if (friend && witness) add("kept_it_secret", 42, [actor, friend, witness], () => secret(actor, friend, witness));
            }
        }
        for (const actor of orderedGroup(apprentices, playerCatId)) {
            const mentor = cats.find(cat => cat.id === actor.mentorId && ["Warrior", "Deputy", "Leader", "Elder"].includes(cat.rank));
            if (!mentor) continue;
            const friend = apprentices.find(cat => cat !== actor && cat.mentorId === mentor.id);
            if (!friend) continue;
            add("that_was_my_catch", 28, [actor, friend, mentor], () => disputedCatch(actor, friend, mentor));
            if ((friend.skills.climbing ?? 0) <= 5) {
                add("left_up_there", 28, [actor, friend, mentor], () => leftInTree(actor, friend, mentor));
            }
        }
        return stories.length ? game.pick(stories)() : null;
    }

    function orderedGroup(cats, playerCatId) {
        const player = cats.find(cat => cat.id === playerCatId);
        const others = cats.filter(cat => cat !== player);
        const first = others.length && game.pick(others);
        return [player, first, ...others.filter(cat => cat !== first)].filter(Boolean);
    }

    function resolveConflict({ id, action, outcome, changes }, participants) {
        const { actor, friend, mentor } = participants;
        const { day, playerCatId } = game.getState();
        for (const [from, to, change, trust, admiration] of changes) {
            const cat = participants[from], other = participants[to];
            Relationships.setRelationship(cat, other, bond(cat, other) + change, bond(other, cat));
            if (trust) Relationships.adjustTrust(cat, other, trust);
            if (admiration) Relationships.adjustJealousyAdmiration(cat, other, admiration);
        }
        if (id === "that_was_my_catch" && action === "quiet") {
            Relationships.startRivalry(friend, actor, "mentor_praise", mentor.id, day);
        }
        if (id === "first_patrol_without_me") {
            delete actor.firstWarriorPatrol;
            if (action === "brag") Relationships.startRivalry(friend, actor, "patrol_spot", actor.id, day);
        }
        if (id === "promised_to_wait") {
            delete actor.examSupport.missedDay;
            actor.examSupport.broken = action === "withdraw";
        }
        const ally = id === "game_has_rules" && action !== "allow"
            ? (actor.id === playerCatId ? actor : participants.playmate).id : undefined;
        const description = StoryEvents.formatText(outcome, participants);
        game.record(id, Object.values(participants), {
            description, growingUpChoice: action, growingUpAllyId: ally,
            ...(id === "first_patrol_without_me" && { growingUpLearnerId: friend.id }), importance: 3
        });
        return description;
    }

    function findStory(cats) {
        const { day, dayOfMoon, playerCatId } = game.getState();
        const apprentices = cats.filter(isApprentice);
        const kits = cats.filter(isKit);
        const transitions = [];
        for (const actor of apprentices) {
            const milestone = actor.apprenticeMilestone;
            if (!milestone || day - milestone.day > 8) continue;
            const younger = !milestone.visited && friendFor(actor, kits, () => true);
            if (younger) transitions.push(nurseryVisit(actor, younger));
            if (!milestone.settled) {
                const older = apprentices.filter(other => other !== actor && friendly(actor, other) &&
                    (!other.apprenticeMilestone || other.apprenticeMilestone.day <= milestone.day));
                const familiar = older.find(other => other.memories?.some(memory => memory.event === "one_nest_left_empty" &&
                    memory.participants?.includes(actor.id))) ?? older.find(other => actor.memories?.some(memory =>
                    memory.event === "game_has_rules" && memory.growingUpAllyId === other.id));
                const friend = familiar ?? friendFor(actor, older, () => true, 0) ?? older[0];
                if (friend) transitions.push(firstNight(actor, friend));
            }
        }
        if (transitions.length) {
            return transitions.find(entry => entry.participants.actor.id === playerCatId ||
                entry.participants.friend.id === playerCatId) ?? transitions[0];
        }

        const conflict = findConflict(cats);
        if (conflict) return conflict;

        const preparing = apprentices.filter(actor => {
            const exam = actor.medicineTrack ? actor.medicineExam : actor.warriorExam;
            return !actor.examSupport && !exam?.promoteDay && (actor.age === 11 && dayOfMoon >= 20 ||
                actor.age >= 12 && ((exam?.retryDay ?? 0) > day ||
                    actor.medicineTrack && actor.id === playerCatId && !exam?.answers?.length));
        });
        for (const actor of preparing) {
            const friend = friendFor(actor, apprentices, () => true);
            if (friend) return examPromise(actor, friend);
        }

        if (kits.length < 2 || !game.chance(.16)) return null;
        const eligible = kits.flatMap(actor => kits.filter(friend => actor !== friend && friendly(actor, friend) &&
            StoryEvents.canPairExperienceEvent({ id: "wrecked_moss_ball", pairCooldown: 20 }, actor, friend))
            .map(friend => ({ actor, friend })));
        if (!eligible.length) return null;
        const { actor, friend } = eligible.find(pair => pair.actor.id === playerCatId) ?? game.pick(eligible);
        return mossBall(actor, friend);
    }

    function resolve({ eventId, action, outcome, gain, trust }, { actor, friend }) {
        if (eventId === "one_nest_left_empty") actor.apprenticeMilestone.visited = true;
        if (eventId === "first_night_in_den") {
            actor.apprenticeMilestone.settled = true;
            if (friend.apprenticeMilestone?.day === actor.apprenticeMilestone.day) friend.apprenticeMilestone.settled = true;
        }
        if (eventId === "promise_before_exam") actor.examSupport = { friendId: friend.id, action };
        if (gain > 0) strengthen(actor, friend, gain);
        if (gain < 0) Relationships.setRelationship(friend, actor, bond(friend, actor) + gain, bond(actor, friend));
        if (trust) Relationships.adjustTrust(friend, actor, trust);
        const description = StoryEvents.formatText(outcome, { actor, friend });
        game.record(eventId, [actor, friend], { description, growingUpChoice: action, importance: 3 });
        return description;
    }

    function daily(cats) {
        const { day } = game.getState();
        const kits = cats.filter(cat => available(cat) && isKit(cat));
        const apprentices = cats.filter(cat => available(cat) && isApprentice(cat));
        const drills = ["hunting", "climbing", "swimming"];
        for (const [group, event] of [[kits, "kit_shared_nest"], [apprentices, "apprentice_peer_practice"]]) {
            if (group.length < 2 || !game.chance(.22)) continue;
            const candidates = [];
            for (const actor of group) {
                for (const friend of group) {
                    if (actor === friend || !friendly(actor, friend) || !StoryEvents.canPairExperienceEvent(
                        { id: event, pairCooldown: 8 }, actor, friend)) continue;
                    const skill = event === "apprentice_peer_practice"
                        ? drills.find(skill => (actor.skills[skill] ?? 0) >= (friend.skills[skill] ?? 0) + 3)
                        : null;
                    if (event === "kit_shared_nest" || skill) candidates.push({ actor, friend, skill });
                }
            }
            if (!candidates.length) continue;
            const { actor, friend, skill } = game.pick(candidates);
            const description = skill
                ? `${actor.name} noticed ${friend.name} struggling with ${skill} and showed ${CatPronouns.get(friend).object} how to get it right.`
                : `${actor.name} saved the warmest spot in the nest for ${friend.name}. The kits curled up together as the nursery cooled.`;
            strengthen(actor, friend, 1);
            Relationships.adjustTrust(friend, actor, 1);
            if (skill && Relationships.rivalriesWith(friend, actor).length) {
                Relationships.adjustJealousyAdmiration(friend, actor, 2);
            }
            StoryEvents.recordPairEvent(event, actor, friend);
            game.contact([actor, friend], day);
            game.log(skill ? "training" : "camp",
                `${skill ? "Show Me Again" : "The Best Spot in the Nest"} · ${description}`);
        }
    }

    function examFailed(actor) {
        const support = actor.examSupport;
        if (!support || support.followedUp) return;
        support.followedUp = true;
        const friend = game.getCat(support.friendId);
        if (!friend || !available(friend) || !available(actor) || !friendly(actor, friend)) return;
        const { day, cats } = game.getState();
        if (support.action === "wait" && cats.some(other => other !== actor && other !== friend && available(other) &&
            (other.warriorExam?.promoteDay === day + 1 || other.medicineExam?.promoteDay === day + 1))) {
            support.missedDay = day;
            return;
        }
        const description = support.action === "practice"
            ? `${friend.name} found ${actor.name} after the exam and offered to practice together before the next attempt.`
            : `${friend.name} was waiting in camp when ${actor.name} returned. They sat together and talked about trying again.`;
        strengthen(actor, friend, 2);
        game.record("exam_encouragement", [actor, friend], { description, importance: 3, logToChronicle: true });
    }

    function graduated(actor) {
        if (actor.rank === "Warrior") actor.awaitingFirstWarriorPatrol = true;
        const support = actor.examSupport;
        delete actor.examSupport;
        const practice = actor.memories?.findLast(memory => memory.event === "first_patrol_without_me" &&
            memory.growingUpChoice === "practice" && memory.growingUpLearnerId === actor.id);
        const helper = game.getCat(practice?.participants?.[0]);
        const promisedFriend = game.getCat(support?.friendId);
        const canJoin = friend => friend && available(friend) && friendly(actor, friend);
        const helped = canJoin(helper);
        const friend = helped ? helper : promisedFriend;
        if (!canJoin(friend) || !available(actor) || !helped && (support?.broken || support?.missedDay != null)) return;
        const description = helped
            ? `${friend.name} greeted ${actor.name} by ${CatPronouns.get(actor).possessive} new name. ${actor.name} remembered the extra practice they had shared while waiting to graduate.`
            : `${friend.name} greeted ${actor.name} by ${CatPronouns.get(actor).possessive} new name as soon as the ceremony ended, remembering their promise before the exam.`;
        strengthen(actor, friend, 2);
        game.record("exam_promise_kept", [actor, friend], { description, importance: 3, logToChronicle: true });
    }

    function patrol(patrol, cats) {
        const { day } = game.getState();
        for (const actor of patrol.filter(cat => cat.rank === "Warrior" && cat.awaitingFirstWarriorPatrol)) {
            delete actor.awaitingFirstWarriorPatrol;
            const friend = friendFor(actor, cats, cat => available(cat) && isApprentice(cat) &&
                retryDay(cat) > day);
            if (friend) actor.firstWarriorPatrol = { day, friendId: friend.id };
        }
    }

    return { initialize, kitPromoted, findStory, resolve, resolveConflict, daily, examFailed, graduated, patrol };
})();
