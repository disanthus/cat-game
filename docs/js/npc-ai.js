
/*  NPC AI
   Handles autonomous cat activities and social behavior. */

window.NPC = (() => {
    let game = null;

    // Receive helpers from the main game.
    function initialize(dependencies) {
        game = dependencies;
    }

    function prefersCamp(cat) {
        const state = game.getState();
        const aching = CatConditions.hasJointAche(cat, state.day);
        if (!aching && !CatConditions.hasLimp(cat)) return false;
        if (cat.campPreference?.day !== state.day) {
            const pushes = CatConditions.pushesThroughExertion(cat);
            const chance = aching ? (pushes ? .65 : .85) : (pushes ? .20 : .60);
            cat.campPreference = { day: state.day, stay: game.chance(chance) };
        }
        return cat.campPreference.stay;
    }

    // Let NPCs choose their daily activities.
    function chooseNpcActivity(cat) {
        if (!game) {
            console.error("NPC AI has not been initialized.");
            return "rest";
        }

        const state = game.getState();
        const duty = CatConditions.duty(cat, state.day);
        if (duty === "rest" || state.campRestDay === state.day) return "rest";

        if (cat.rank === "Kit" || cat.age < 6) {
            if (cat.energy < 35) return "rest";
            return game.pick(["play", "socialize", "rest"]);
        }

        if (cat.health < 35 || cat.energy < 20) {
            return "rest";
        }
        if (prefersCamp(cat)) return game.pick(["rest", "rest", "socialize"]);
        if (duty === "light") {
            const activities = ["rest", "rest", "socialize"];
            if (cat.preferences?.favoriteActivity === "training" && game.canTrainNpcSkill(cat, "stealth")) {
                activities.push("train");
            }
            return game.pick(activities);
        }

        const goal = ApprenticeExams.practiceGoal(cat, game.getState().day);
        const pursuingGoal = goal && goal.completedDay == null;
        const recoverySkill = SensoryAccess.retrainingSkills(cat).find(skill => game.canTrainNpcSkill(cat, skill));
        const focus = pursuingGoal ? goal.skill : recoverySkill ?? MedicineExams.trainingFocus(cat) ?? ApprenticeExams.trainingFocus(cat);
        if (game.getState().prey >= 5 && focus && game.canTrainNpcSkill(cat, focus) &&
            game.chance(pursuingGoal ? .35 : .60)) {
            return "train";
        }

        const choices = [];

        switch (cat.personality) {
            case "bold":
                choices.push("explore", "train", "hunt");
                break;
            case "curious":
            case "observant":
                choices.push("explore", "explore", "hunt");
                break;
            case "gentle":
            case "loyal":
                choices.push("socialize", "socialize", "hunt");
                break;
            case "patient":
                choices.push("train", "rest", "hunt");
                break;
            case "playful":
                choices.push("play", "socialize", "hunt");
                break;
            case "wary":
                choices.push("rest", "hunt", "train");
                break;
            case "proud":
            case "stubborn":
                choices.push("train", "hunt", "explore");
                break;
            default:
                choices.push("hunt", "train", "socialize");
        }

        if (game.getState().prey < 5) {
            choices.push("hunt", "hunt");
        }

        if (cat.energy < 40) {
            choices.push("rest", "rest");
        }

        // Cats with strong friendships are more likely to socialize.
        const friends = game.livingCats().filter(other =>
            other.id !== cat.id &&
            !other.quarantined &&
            other.age >= 6 &&
            game.relationship(cat, other) >= 60
        );

        if (friends.length > 0) {
            choices.push("socialize", "socialize");
        }

        if (cat.pregnancy) {
            return game.pick(["rest", ...choices.filter(activity => activity !== "hunt" && activity !== "explore")]);
        }
        return game.pick(choices);
    }


    // Resolve an NPC's daily activity.
    function performNpcActivity(cat) {
        if (!game) {
            console.error("NPC AI has not been initialized.");
            return;
        }

        const activity = chooseNpcActivity(cat);
        const state = game.getState();
        let result = "";

        if (activity === "rest") {
            cat.energy = game.clamp(cat.energy + game.rand(12, 24), 0, 100);
            cat.hunger = game.clamp(cat.hunger - game.rand(2, 6), 0, 100);

            if (cat.health < 100 && cat.hunger < 60) {
                cat.health = game.clamp(cat.health + game.rand(1, 5), 0, 100);
            }

            result = `${cat.name} rested at camp and recovered some energy.`;
        } else if (activity === "hunt") {
            cat.energy = game.clamp(cat.energy - game.rand(6, 12), 0, 100);
            cat.hunger = game.clamp(cat.hunger + game.rand(3, 8), 0, 100);
            cat.experience += 1;

            const huntingSkill = CatConditions.skill(cat, "hunting", 1);
            let successChance = 0.35 + huntingSkill * 0.06;

            if (cat.personality === "observant") successChance += 0.08;
            if (cat.personality === "patient") successChance += 0.06;
            if (cat.personality === "playful") successChance -= 0.04;

            if (Math.random() < game.clamp(successChance, 0.15, 0.90)) {
                const preyCaught = window.ClanQuirks.patrolPrey([cat], game.rand(1, 2));
                state.prey += preyCaught;

                if (game.chance(0.25)) {
                    cat.skills.hunting = game.clamp((cat.skills.hunting || 1) + 1, 0, 10);
                }

                result = `${cat.name} caught ${preyCaught} prey while hunting.`;
            } else {
                result = `${cat.name} returned from hunting without catching anything.`;
            }
        } else if (activity === "train") {
            const goal = ApprenticeExams.practiceGoal(cat, state.day);
            const focus = [goal?.completedDay == null ? goal?.skill : null,
                ...SensoryAccess.retrainingSkills(cat), MedicineExams.trainingFocus(cat), ApprenticeExams.trainingFocus(cat)]
                .find(skill => skill && game.canTrainNpcSkill(cat, skill));
            const skills = ["hunting", "fighting", "stealth", "agility", "stamina"]
                .filter(skill => game.canTrainNpcSkill(cat, skill));
            const skill = focus ?? game.pick(skills);

            cat.energy = game.clamp(cat.energy - game.rand(8, 15), 0, 100);
            cat.hunger = game.clamp(cat.hunger + game.rand(4, 9), 0, 100);
            cat.experience += game.rand(1, 3);

            if (game.chance(0.45)) {
                cat.skills[skill] = game.clamp((cat.skills[skill] ?? 1) + 1, 0, 10);
                result = `${cat.name} practiced ${skill} and improved ${CatPronouns.get(cat).possessive} skill.`;
            } else {
                result = `${cat.name} spent time practicing ${skill}.`;
            }
            game.recordExamPractice(cat, skill);
        } else if (activity === "socialize") {
            const others = game.livingCats().filter(other =>
                other.id !== cat.id && other.age >= 6 && !other.quarantined
            );

            if (others.length === 0) {
                cat.energy = game.clamp(cat.energy + 5, 0, 100);
                return;
            }

            const trustedCompany = others.filter(other => !window.Relationships.enmityWith(cat, other));
            const company = trustedCompany.length && game.chance(.80) ? trustedCompany : others;
            const friends = company.filter(other =>
                game.relationship(cat, other) >= 60
            );

            const other = ClanSocial.routineCompany(cat, company) ?? (friends.length > 0 && game.chance(0.70)
                ? game.pick(friends)
                : game.pick(company));

            const bond = game.relationship(cat, other);
            let change = game.rand(1, 4);

            if (["gentle", "loyal", "playful"].includes(cat.personality)) {
                change = Math.min(4, change + 1);
            }

            const difficultPersonalities = ["stubborn", "proud", "wary"];
            const easygoingPersonalities = ["gentle", "loyal", "playful"];

            let clashChance = 0.10;

            const distrust = window.Relationships.enmityWith(cat, other)?.distrust ?? 0;
            clashChance += distrust * .08;

            if (cat.personality !== other.personality) {
                clashChance += 0.15;
            }

            if (difficultPersonalities.includes(cat.personality)) {
                clashChance += 0.15;
            }

            if (difficultPersonalities.includes(other.personality)) {
                clashChance += 0.15;
            }

            if (easygoingPersonalities.includes(cat.personality)) {
                clashChance -= 0.05;
            }

            if (easygoingPersonalities.includes(other.personality)) {
                clashChance -= 0.05;
            }

            clashChance = game.clamp(clashChance, 0.05, 0.70);

            if (game.chance(clashChance)) {
                change = -game.rand(2, 6);
            }

            const bondChange = change > 0 ? game.routineBondGain(bond, change) : change;
            game.setRelationship(cat, other, bond + bondChange);

            // // Strong bonds can lead to becoming mates.
            // if (
            //     game.canBecomeNaturalMates(cat, other) &&
            //     !cat.relationships.mates.includes(other.id) &&
            //     game.chance(0.10)
            // ) {
            //     if (!cat.relationships.mates.includes(other.id)) {
            //         cat.relationships.mates.push(other.id);
            //     }

            //     if (!other.relationships.mates.includes(cat.id)) {
            //         other.relationships.mates.push(cat.id);
            //     }

            //     cat.relationships.crushes =
            //         cat.relationships.crushes.filter(id => id !== other.id);

            //     other.relationships.crushes =
            //         other.relationships.crushes.filter(id => id !== cat.id);

            //     result = `${cat.name} and ${other.name} have become mates!`;

            //     game.recordCatEvent("became_mates", [cat, other], {
            //         importance: 5,
            //         description: `${cat.name} and ${other.name} became mates!`
            //     });
            // }

            let relationshipMoment = "";
            if (change > 0) {
                game.refreshMutualCrush(cat, other);
                result = [game.tryDevelopCrush(cat, other), game.tryDevelopCrush(other, cat)]
                    .filter(Boolean)
                    .join(" ");
                relationshipMoment = ClanSocial.romanceMoment(cat, other);
                if (result) game.showNotice(result);
            }

            cat.energy = game.clamp(cat.energy - 3, 0, 100);
            cat.experience += 1;

            if (!result) {
                const gossip = game.tryGenerateGossip(cat, other);

                if (gossip) {
                    result = gossip;
                } else if (change > 0) {
                    result = relationshipMoment || ClanSocial.rememberRoutine(cat, other) ||
                        `${cat.name} spent time with ${other.name}.`;
                    if (bondChange > 0) result += " Their bond grew closer.";
                } else {
                    result = `${cat.name} and ${other.name} had a small disagreement.`;
                }
            }

            if (change < 0) {
                game.recordCatEvent("disagreement", [cat, other], {
                    importance: 2,
                    description: `${cat.name} and ${other.name} had a disagreement.`
                });
            } else {
                game.recordCatEvent("friendly_interaction", [cat, other], {
                    importance: 1,
                    description: `${cat.name} and ${other.name} spent time together.`
                });
            }
        } else if (activity === "explore") {
            const locations = game.LOCATIONS.filter(
                loc => loc.id !== "moonpool"
            );
            const location = game.pick(locations);

            cat.energy = game.clamp(cat.energy - game.rand(8, 16), 0, 100);
            cat.hunger = game.clamp(cat.hunger + game.rand(4, 9), 0, 100);
            cat.experience += game.rand(1, 3);

            const curiosity = cat.skills.curiosity || 1;
            const discoveryChance = 0.15 + curiosity * 0.07;

            if (Math.random() < game.clamp(discoveryChance, 0.15, 0.80)) {
                cat.skills.curiosity = game.clamp(curiosity + 1, 0, 10);

                if (location.id === "ruins" && game.chance(0.5)) {
                    state.prey += 1;
                    result = `${cat.name} explored ${location.name} and found something useful, including a piece of prey.`;
                } else {
                    result = `${cat.name} explored ${location.name} and discovered something interesting.`;
                }
            } else if (game.chance(location.risk * 0.08)) {
                const damage = game.rand(2, 8);
                cat.health = game.clamp(cat.health - damage, 0, 100);
                result = `${cat.name} explored ${location.name} and returned with a few scratches (-${damage} health).`;
            } else {
                result = `${cat.name} wandered through ${location.name} and learned the territory a little better.`;
            }
        } else if (activity === "play") {
            cat.energy = game.clamp(cat.energy - game.rand(2, 7), 0, 100);
            cat.hunger = game.clamp(cat.hunger + game.rand(1, 4), 0, 100);
            cat.experience += 1;

            result = `${cat.name} played around camp, pouncing on leaves and chasing shadows.`;
        }

        if (activity === "hunt" || activity === "explore") {
            CatConditions.recordOutdoorActivity(cat, state.day, game.logEvent);
        }
        if (result) {
            cat.notes.push(`Day ${state.day}: ${result}`);

            if (cat.notes.length > 30) {
                cat.notes.shift();
            }

            if (
                activity === "explore" ||
                result.includes("improved") ||
                result.includes("disagreement") ||
                (
                    !result.includes("has started developing feelings") &&
                    game.chance(0.35)
                )
            ) {
                game.logEvent("cat", result);
            }
        }
    }

    // NPC decision making for events and such
    function evaluateDecision(cat, otherCat, situation) {
        if (!cat) return 0;

        let score = 50;

        const personality = cat.personality?.toLowerCase() || "";

        const personalityEffects = {
            bold: {
                risk: 25,
                social: 10,
                investigation: 15
            },
            ambitious: {
                risk: 15,
                social: 5,
                investigation: 10
            },
            stubborn: {
                risk: 15,
                social: -5,
                investigation: 5
            },
            loyal: {
                risk: 5,
                social: 10,
                investigation: 0,
                protective: 25
            },
            playful: {
                risk: 5,
                social: 15,
                investigation: 10
            },
            helpful: {
                protective: 20,
                social: 10
            },
            curious: {
                investigation: 25,
                risk: 5
            },
            gentle: {
                protective: 15,
                social: 10,
                risk: -5
            },
            patient: {
                investigation: 5,
                risk: -5
            },
            observant: {
                investigation: 20,
                risk: -5
            },
            proud: {
                confrontation: 20,
                social: -5
            },
            wary: {
                risk: -25,
                investigation: -5
            }
        };

        const effects = personalityEffects[personality] || {};

        score += effects[situation.type] ?? 0;

        // Courage affects willingness to take risks
        const courage = cat.preferences?.courage ?? 5;
        score += (courage - 5) * 5;

        // Some situations benefit from particular skills
        if (situation.skill) {
            const skill = CatConditions.skill(cat, situation.skill);
            score += (skill - 3) * 5;
        }

        // Relationship with the other cat
        if (otherCat && window.Relationships) {
            const bond = window.Relationships.relationship(cat, otherCat);
            score += bond * (situation.relationshipWeight ?? 0.2);
        }

        // Add some unpredictability
        score += Math.random() * 10 - 5;

        return Math.max(0, Math.min(100, score));
    }

    return {
        initialize,
        prefersCamp,
        chooseNpcActivity,
        performNpcActivity,
        evaluateDecision
    };
})();
