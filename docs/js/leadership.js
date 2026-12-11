window.Leadership = (() => {
    const startingLives = 9;
    const lowStanding = 35;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

    function lifeLabel(leader) {
        const lives = leader.leaderLives;
        if (lives == null) return "Awaiting nine lives";
        return `${lives} ${lives === 1 ? "life" : "lives"} remaining`;
    }

    function bless(leader) {
        if (!leader.alive || leader.rank !== "Leader" || leader.leaderLives != null) return false;
        leader.leaderLives = startingLives;
        return true;
    }

    function spendLife(leader, day, cause, fatalCondition) {
        if (leader.rank !== "Leader" || leader.leaderLives == null) return null;
        const repeated = leader.lastLifeLoss?.day === day && leader.lastLifeLoss?.cause === cause;
        if (leader.leaderLives <= 0) return null;
        if (!repeated) {
            leader.leaderLives--;
            leader.lastLifeLoss = { day, cause };
        }
        if (!leader.leaderLives) return null;
        if (fatalCondition) {
            const mortalConditions = Array.isArray(fatalCondition) ? fatalCondition : [fatalCondition];
            leader.conditions = (leader.conditions ?? []).filter(condition => !mortalConditions.includes(condition));
        }
        leader.health = Math.max(leader.health, 65);
        return { repeated, message: `${cause} After a few moments, ${leader.name} drew breath again. ${lifeLabel(leader)}.` };
    }

    function respectToward(cat, leader) {
        return cat.relationships?.respectByCat?.[leader.id] ?? 50;
    }

    function adjustRespect(cat, leader, amount) {
        const ties = cat.relationships ??= {};
        (ties.respectByCat ??= {})[leader.id] = clamp(respectToward(cat, leader) + amount, 0, 100);
    }

    function objection(cat, leader, concern, trust) {
        const respect = respectToward(cat, leader);
        const distrust = trust < lowStanding;
        const doubtsJudgment = respect < lowStanding;
        const outspoken = [cat.personality, cat.secondaryPersonality]
            .some(trait => ["bold", "proud", "stubborn", "ambitious"].includes(trait));
        return {
            catId: cat.id,
            reason: distrust ? "intentions" : "judgment",
            chance: clamp(.04 + concern * .22 + (doubtsJudgment ? .24 : 0) +
                (distrust ? .17 : 0) + (outspoken ? .06 : 0) - (respect >= 70 && trust >= 70 ? .14 : 0), 0, .8)
        };
    }

    function changeUnrest(state, amount) {
        state.clanUnrest = clamp((state.clanUnrest ?? 0) + amount, 0, 100);
    }

    function mediationChange(action, bond, trust, respect, guarded) {
        const receptive = trust * .65 + respect * .35 - (guarded ? 8 : 0) >= 42;
        if (action === "reconcile") {
            if (!receptive || bond <= -80) return 0;
            return bond <= -25 ? 4 : bond < 40 ? 6 : 8;
        }
        if (!receptive || bond >= 45) return 0;
        return bond >= 0 ? -3 : bond >= -30 ? -4 : -6;
    }

    function disasterAdviceChance(trust, bond) {
        return clamp(.45 + (trust - 50) * .006 + bond * .0035, .05, .95);
    }

    function disasterStanding({ deaths, injuries, severeInjuries, livesLost }) {
        if (deaths) {
            return {
                trust: -Math.min(30, 9 + deaths * 5 + injuries + severeInjuries + livesLost * 3),
                respect: -Math.min(24, 6 + deaths * 4 + injuries + severeInjuries + livesLost * 2)
            };
        }
        if (injuries > 1 || severeInjuries || livesLost) {
            return {
                trust: -Math.min(13, 2 + injuries * 2 + severeInjuries + livesLost * 3),
                respect: -Math.min(9, 1 + injuries + severeInjuries + livesLost * 2)
            };
        }
        return injuries ? { trust: 2, respect: 2 } : { trust: 5, respect: 4 };
    }

    return {
        lifeLabel, bless, spendLife, respectToward, adjustRespect, objection, changeUnrest, mediationChange,
        disasterAdviceChance, disasterStanding
    };
})();
