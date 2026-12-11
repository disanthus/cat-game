window.CatConditions = (() => {
    const severityOrder = { mild: 1, serious: 2, severe: 3 };
    const dailyCareActions = 2;
    const definitions = {
        scrape: {
            name: "Scrape",
            signs: "Surface wound",
            initialSeverity: "mild",
            mild: { treatment: "clean the scrape", recovery: [1, 2], natural: [2, 4] }
        },
        brokenLeg: {
            name: "Broken leg",
            signs: "Unable to put weight on a leg",
            initialSeverity: "serious",
            serious: {
                treatment: "set and splint the leg", recovery: [3, 6], natural: [6, 9],
                deadline: 3, penalties: { agility: 2, climbing: 2, swimming: 3 }
            }
        },
        burn: {
            name: "Burn",
            signs: "Painful patch of skin",
            initialSeverity: "serious",
            serious: {
                treatment: "dress the burn", recovery: [4, 7], natural: [7, 11],
                penalties: { agility: 1, stamina: 1 }
            },
            severe: {
                treatment: "dress the burn", doses: 2, recovery: [5, 8], natural: [9, 13], damage: 6,
                penalties: { agility: 2, stamina: 2 }
            }
        },
        heatExhaustion: {
            name: "Heat exhaustion",
            signs: "Panting and weakness",
            initialSeverity: "mild",
            mild: {
                treatment: "provide shade, water, and rest", recovery: [1, 2], natural: [2, 3],
                penalties: { stamina: 1 }
            },
            serious: {
                treatment: "cool them down and provide supportive care", recovery: [2, 3], natural: [3, 5],
                penalties: { stamina: 2 }
            }
        },
        infection: {
            name: "Infection",
            signs: "Swelling around a wound",
            initialSeverity: "mild",
            mild: {
                treatment: "clean and dress the infected wound", recovery: [2, 4],
                worsensAfter: 3, penalties: { stamina: 1 }
            },
            serious: {
                treatment: "clean the wound and change the dressing", doses: 2, recovery: [3, 5],
                worsensAfter: 3, natural: [3, 6], damage: 2, penalties: { stamina: 2 },
                sensoryLoss: { treated: .05, untreated: .12 }
            },
            severe: {
                treatment: "tend the wound and provide supportive care", doses: 3, recovery: [4, 6],
                natural: [5, 8], damage: 5, penalties: { stamina: 3 },
                sensoryLoss: { treated: .15, untreated: .35 }
            }
        },
        greencough: {
            name: "Greencough",
            signs: "Coughing and low energy",
            initialSeverity: "mild",
            mild: { treatment: "provide rest and supportive care", recovery: [1, 3], worsensAfter: 3 },
            serious: {
                treatment: "provide rest and supportive care", doses: 2, recovery: [3, 5], worsensAfter: 3,
                damage: 3, penalties: { stamina: 1 }
            },
            severe: {
                treatment: "tend to breathing", doses: 3, recovery: [4, 7], natural: [8, 12],
                damage: 12, penalties: { stamina: 3 }
            }
        }
    };

    const lastingEffects = {
        limp: { name: "Limp", penalties: { agility: 1, climbing: 1 } }
    };

    const contactRisk = { conversation: .035, patrol: .08, close: .12 };
    const conditionRules = condition => definitions[condition.id][condition.severity];
    const hasLimp = cat => cat.permanentEffects?.includes("limp") ?? false;
    const hasJointAche = (cat, day) => day <= cat.jointAcheUntilDay;
    const physicalFavorites = ["hunting", "exploring", "training"];
    const competitiveGoals = ["patrol_spot", "patrol_lead", "deputy_appointment"];

    function pushesThroughExertion(cat) {
        return cat.personality === "ambitious" || cat.secondaryPersonality === "ambitious" ||
            physicalFavorites.includes(cat.preferences?.favoriteActivity) ||
            Object.values(cat.relationships?.conflicts ?? {}).some(entry =>
                Object.values(entry.rivalries ?? {}).some(rivalry => competitiveGoals.includes(rivalry.kind)));
    }

    function recordOutdoorActivity(cat, day, log) {
        if (cat.lastOutdoorActivityDay === day) return;
        const previous = cat.lastOutdoorActivityDay === day - 1 ? cat.consecutiveOutdoorDays ?? 0 : 0;
        cat.lastOutdoorActivityDay = day;
        cat.consecutiveOutdoorDays = previous + 1;
        if (hasJointAche(cat, day)) return;

        const pushes = pushesThroughExertion(cat);
        const vulnerable = hasLimp(cat) || cat.rank === "Elder";
        const days = cat.consecutiveOutdoorDays;
        const risk = vulnerable && days >= 2 ? .12 + Math.min(days - 2, 2) * .07 + (pushes ? .15 : 0) :
            !vulnerable && pushes && days >= 4 ? .05 : 0;
        if (risk && Math.random() < risk) {
            cat.jointAcheUntilDay = day + rollDuration([1, 3]);
            log("condition", `${cat.name} came back with aching joints after ${days} days of outdoor activity.`);
        }
    }

    function rollDuration([minimum, maximum]) {
        return minimum + Math.floor(Math.random() * (maximum - minimum + 1));
    }

    function add(cat, id, day, log, incubation = 0, severity = definitions[id]?.initialSeverity) {
        const definition = definitions[id];
        if (!definition?.[severity] || cat.alive === false || cat.conditions?.some(condition => condition.id === id)) {
            return false;
        }

        cat.conditions ??= [];
        cat.conditions.push({
            id,
            severity,
            stageDay: day + incubation,
            pendingOnset: incubation > 0,
            recoveryDay: null,
            treatedDay: null
        });
        if (!incubation) {
            const article = id === "greencough" || id === "heatExhaustion" ? "" :
                /^[aeiou]/i.test(severity) ? "an " : "a ";
            log("condition", `${cat.name} has ${article}${severity} ${definition.name.toLowerCase()}.`);
        }
        return true;
    }

    function skill(cat, name, minimumBase = 0) {
        let penalty = 0;
        for (const condition of cat.conditions ?? []) {
            penalty += conditionRules(condition).penalties?.[name] ?? 0;
        }
        for (const effect of cat.permanentEffects ?? []) {
            penalty += lastingEffects[effect].penalties[name] ?? 0;
        }
        const base = Math.max(minimumBase, cat.skills?.[name] ?? 0);
        return Math.max(0, base - penalty);
    }

    function recordContact(participants, kind, day) {
        const cats = [...new Set(participants)].filter(cat => cat.alive !== false && !cat.quarantined);
        const infectious = cats.filter(cat => isContagious(cat, day));

        for (const cat of cats) {
            if (cat.conditions?.some(condition => condition.id === "greencough")) continue;
            for (const source of infectious) {
                const risk = contactRisk[kind];
                // Keep the closest contact for each pair so repeated dialogue cannot inflate exposure.
                cat.greencoughExposure ??= {};
                const exposure = cat.greencoughExposure[source.id] ?? 0;
                cat.greencoughExposure[source.id] = Math.max(exposure, risk);
            }
        }
    }

    function isContagious(cat, day) {
        return (cat.conditions ?? []).some(condition => condition.id === "greencough" &&
            condition.stageDay <= day && (condition.contagiousThrough == null || day <= condition.contagiousThrough));
    }

    function duty(cat, day) {
        if (cat.quarantined || isContagious(cat, day)) return "rest";
        let status = "full";
        for (const condition of cat.conditions ?? []) {
            if (condition.stageDay > day || (condition.recoveryDay != null && condition.recoveryDay <= day)) continue;
            if (condition.id === "scrape") continue;
            if (cat.health < 35) return "rest";
            if (condition.severity === "mild") {
                if (condition.id === "heatExhaustion" && condition.recoveryDay == null) return "rest";
                status = "light";
                continue;
            }
            if (condition.recoveryDay == null) return "rest";
            const start = condition.treatedDay ?? condition.stageDay;
            const lightDutyDay = start + Math.ceil((condition.recoveryDay - start) / 2);
            if (day < lightDutyDay) return "rest";
            status = "light";
        }
        return status;
    }

    function careActionsLeft(healer, day) {
        if (healer.lastTreatmentDay !== day) return dailyCareActions;
        return Math.max(0, dailyCareActions - (healer.careActionsUsed ?? 1));
    }

    function spendCareAction(healer, day) {
        if (!careActionsLeft(healer, day)) return false;
        healer.careActionsUsed = dailyCareActions - careActionsLeft(healer, day) + 1;
        healer.lastTreatmentDay = day;
        return true;
    }

    function patientsNeedingTreatment(cats, day) {
        const patients = [];
        for (const cat of cats) {
            if (cat.alive === false) continue;
            for (const condition of cat.conditions ?? []) {
                if (condition.stageDay > day || condition.lastTreatmentAttemptDay === day) continue;
                const rules = conditionRules(condition);
                const recovering = condition.recoveryDay != null;
                const optionalRemedy = recovering && condition.basicRecovery && condition.recoveryDay > day + 1;
                if (recovering && !optionalRemedy) continue;
                const deadline = rules.deadline == null ? Infinity : condition.stageDay + rules.deadline;
                const atRisk = !recovering && rules.worsensAfter != null &&
                    day - (condition.lastCareDay ?? condition.stageDay) >= rules.worsensAfter - 1;
                const urgency = optionalRemedy ? 0 :
                    rules.damage && cat.health <= rules.damage * 2 ? 5 :
                    deadline >= day && deadline <= day + 1 ? 4 :
                    condition.severity === "severe" ? 3 :
                    atRisk ? 3 : severityOrder[condition.severity];
                patients.push({
                    cat, condition, rules, name: definitions[condition.id].name,
                    herbCost: 1, dosesNeeded: rules.doses ?? 0, dosesGiven: condition.dosesGiven ?? 0,
                    optionalRemedy, canUseHerb: condition.id !== "brokenLeg" || optionalRemedy,
                    urgency, atRisk, deadline
                });
            }
        }
        patients.sort((a, b) =>
            b.urgency - a.urgency ||
            a.deadline - b.deadline || a.condition.stageDay - b.condition.stageDay
        );
        return patients;
    }

    function treat(healer, patient, day, useHerb = false) {
        const { cat, condition, rules, optionalRemedy, canUseHerb } = patient;
        if (cat.alive === false || condition.lastTreatmentAttemptDay === day ||
            (useHerb ? !canUseHerb : optionalRemedy) || !spendCareAction(healer, day)) return;

        condition.lastTreatmentAttemptDay = day;
        condition.lastCareDay = day;
        const target = healer === cat ? CatPronouns.get(cat).reflexive : cat.name;
        if (rules.doses) {
            if (useHerb) condition.dosesGiven = (condition.dosesGiven ?? 0) + 1;
            if ((condition.dosesGiven ?? 0) < rules.doses) {
                return useHerb
                    ? `${healer.name} gave ${target} dose ${condition.dosesGiven} of ${rules.doses}. The next dose is due tomorrow.`
                    : `${healer.name} provided basic care for ${target}. The condition is stabilized for now.`;
            }
        }

        if (optionalRemedy) {
            condition.basicRecovery = false;
            condition.recoveryDay = Math.max(day + 1, condition.recoveryDay - 1);
            return `${healer.name} gave ${target} a remedy to help recovery along.`;
        }

        const days = rollDuration(rules.recovery) - Math.floor(skill(healer, "healing") / 5);
        const slowerRecovery = !useHerb && condition.id !== "brokenLeg" ? 1 : 0;
        condition.treatedDay = day;
        condition.recoveryDay = day + Math.max(1, days + slowerRecovery) + (condition.treatmentDelay ?? 0);
        condition.basicRecovery = !useHerb;
        if (condition.id === "greencough") condition.contagiousThrough = day + 1;
        return rules.doses
            ? `${healer.name} gave ${target} the final dose. Recovery has begun.`
            : `${healer.name} managed to ${rules.treatment} for ${target}. Recovery has begun.`;
    }

    function progress(cat, condition, day, log, remember, recordDeath) {
        const definition = definitions[condition.id];
        const elapsed = day - condition.stageDay;
        if (elapsed < 0) return true;
        if (elapsed === 0) {
            if (condition.pendingOnset ?? (condition.id === "greencough")) {
                condition.pendingOnset = false;
                log("condition", `${cat.name} began showing signs of ${definition.name.toLowerCase()}.`,
                    { patientId: cat.id, patientName: cat.name, step: "onset" });
            }
            return true;
        }

        const rules = conditionRules(condition);
        const recovering = condition.recoveryDay != null;
        if (!recovering && rules.natural) {
            condition.naturalRecoveryDay ??= condition.stageDay + rollDuration(rules.natural) + (condition.treatmentDelay ?? 0);
        }
        const recoveryDay = recovering ? condition.recoveryDay : condition.naturalRecoveryDay;
        if (recoveryDay != null && day >= recoveryDay) {
            if (condition.id === "brokenLeg") {
                const lateTreatment = condition.treatedDay == null ||
                    condition.treatedDay > condition.stageDay + rules.deadline;
                if (lateTreatment && !cat.permanentEffects?.includes("limp") && Math.random() < .65) {
                    cat.permanentEffects ??= [];
                    cat.permanentEffects.push("limp");
                    const description = `${cat.name}'s broken leg healed with a permanent limp.`;
                    log("condition", description);
                    remember?.(cat, "healed_with_a_limp", description);
                    return false;
                }
            }
            log("condition", `${cat.name} recovered from ${definition.name.toLowerCase()}.`);
            const risk = rules.sensoryLoss?.[recovering ? "treated" : "untreated"];
            if (risk && Math.random() < risk) {
                const description = SensoryAccess.acquireLoss(cat, condition.severity === "severe" && Math.random() < .25);
                if (description) {
                    log("condition", description);
                    remember?.(cat, "acquired_sensory_loss", description);
                }
            }
            return false;
        }

        const protectedByCare = day <= (condition.lastCareDay ?? -Infinity) + 1;
        const earlySevereRecovery = recovering && condition.lastCareDay != null &&
            condition.severity === "severe" && day - condition.treatedDay <= 2;
        if (recovering && !earlySevereRecovery) return true;
        if (rules.damage) {
            const damage = protectedByCare || earlySevereRecovery ? Math.ceil(rules.damage / 2) : rules.damage;
            cat.health = Math.max(0, cat.health - damage);
            if (cat.health === 0) {
                return !recordDeath(cat, `${cat.name} died from ${definition.name.toLowerCase()}.`, condition)?.revived;
            }
        }
        if (!recovering && !protectedByCare && elapsed >= rules.worsensAfter &&
            day - (condition.lastCareDay ?? -Infinity) >= rules.worsensAfter) {
            condition.severity = condition.severity === "mild" ? "serious" : "severe";
            condition.stageDay = day;
            delete condition.naturalRecoveryDay;
            log("condition", `${cat.name}'s ${definition.name.toLowerCase()} became ${condition.severity}.`);
        }
        return true;
    }

    function infectUntreatedScrape(cat, day, log) {
        const scrape = cat.conditions.find(condition => condition.id === "scrape" &&
            condition.recoveryDay == null && !condition.infectionChecked && day - condition.stageDay >= 2);
        if (!scrape) return;
        scrape.infectionChecked = true;
        if (Math.random() < .20 && add(cat, "infection", day, log)) {
            cat.conditions.splice(cat.conditions.indexOf(scrape), 1);
        }
    }

    function advanceDay(cats, day, log, remember, recordDeath, exposureMultiplier = 1) {
        const alreadyInfected = new Set(cats.filter(cat =>
            cat.conditions?.some(condition => condition.id === "greencough")
        ));
        for (const cat of cats) {
            cat.conditions = (cat.conditions ?? []).filter(condition =>
                cat.alive === false || progress(cat, condition, day, log, remember, recordDeath)
            );
            if (cat.alive !== false) infectUntreatedScrape(cat, day, log);
            const exposures = Object.values(cat.greencoughExposure ?? {});
            delete cat.greencoughExposure;
            if (cat.alive === false || alreadyInfected.has(cat) || !exposures.length) continue;
            const escapeChance = exposures.reduce((probability, risk) =>
                probability * (1 - Math.min(1, risk * exposureMultiplier)), 1);
            if (Math.random() < 1 - escapeChance) add(cat, "greencough", day, log, 2);
        }

        // An occasional first case gives outbreaks a way to start in an otherwise healthy clan.
        const living = cats.filter(cat => cat.alive !== false);
        if (day >= 3 && living.length && !alreadyInfected.size && Math.random() < .04) {
            const cat = living[Math.floor(Math.random() * living.length)];
            add(cat, "greencough", day, log, 2);
        }
    }

    function describe(cat, day, observedOnly = false) {
        const active = (cat.conditions ?? []).filter(condition => condition.stageDay <= day).map(condition => {
            const definition = definitions[condition.id];
            if (observedOnly && (condition.diagnosedSeverity !== condition.severity ||
                condition.diagnosedStageDay !== condition.stageDay)) return definition.signs;
            const name = definition.name;
            const doses = conditionRules(condition).doses;
            const status = condition.recoveryDay != null ? "recovering" :
                doses ? `${condition.dosesGiven ?? 0}/${doses} doses given` : "needs care";
            return `${name} · ${condition.severity} · ${status}`;
        });
        const lasting = (cat.permanentEffects ?? []).map(effect => `${lastingEffects[effect].name} · permanent`);
        return [...active, ...lasting, ...(hasJointAche(cat, day) ? ["Joint ache"] : [])];
    }

    return { add, advanceDay, describe, recordContact, recordOutdoorActivity, hasLimp, hasJointAche,
        pushesThroughExertion, skill, patientsNeedingTreatment, treat, isContagious, duty, careActionsLeft, spendCareAction,
        nameFor: id => definitions[id]?.name };
})();
