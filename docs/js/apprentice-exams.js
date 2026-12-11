window.ApprenticeExams = (() => {
    const minimumAge = cat => Math.max(12, cat.discipline?.examMoon ?? 0);
    const RETRY_DAYS = 15;
    const PRACTICE_SESSIONS = 2;
    const TESTS = ["hunting", "fighting", "climbing", "swimming"];
    const SUPERVISOR_RANKS = ["Deputy", "Leader", "Warrior"];

    function isCandidate(cat) {
        return cat.rank === "Apprentice" && !cat.medicineTrack;
    }

    function confident(cat) {
        return TESTS.reduce((total, skill) => total + (cat.skills[skill] ?? 0), 0) >= 12;
    }

    function trainingFocus(cat) {
        if (!isCandidate(cat) || cat.age < minimumAge(cat) || cat.warriorExam?.promoteDay) return null;
        const weak = (cat.warriorExam?.failedSkills ?? []).filter(skill => TESTS.includes(skill) && (cat.skills[skill] ?? 0) < 10);
        const skills = weak.length ? weak : confident(cat) ? [] : TESTS;
        return skills.reduce((lowest, skill) =>
            !lowest || (cat.skills[skill] ?? 0) < (cat.skills[lowest] ?? 0) ? skill : lowest, null);
    }

    function startPracticeGoal(cat) {
        delete cat.examPracticeGoal;
        const skill = trainingFocus(cat);
        if (cat.warriorExam?.retryDay && cat.warriorExam.failedSkills.includes(skill)) {
            cat.examPracticeGoal = { skill, retryDay: cat.warriorExam.retryDay, sessions: 0 };
        }
    }

    function practiceGoal(cat, day) {
        const goal = cat.examPracticeGoal;
        return isCandidate(cat) && goal && goal.retryDay === cat.warriorExam?.retryDay &&
            day < goal.retryDay && cat.warriorExam.failedSkills.includes(goal.skill) ? goal : null;
    }

    function recordPractice(cat, skill, day) {
        const goal = practiceGoal(cat, day);
        if (!goal || goal.completedDay != null || goal.skill !== skill || goal.lastPracticeDay === day) return false;
        goal.lastPracticeDay = day;
        goal.sessions++;
        if (goal.sessions < PRACTICE_SESSIONS) return false;
        goal.completedDay = day;
        return true;
    }

    function practiceStatus(cat, day) {
        const goal = practiceGoal(cat, day);
        if (!goal) return "";
        if (goal.completedDay != null) return `Finished practicing ${goal.skill} for the next exam.`;
        return `Practice ${goal.skill} before Day ${goal.retryDay} (${goal.sessions}/${PRACTICE_SESSIONS} sessions).`;
    }

    function status(cat, day) {
        const exam = cat.warriorExam;
        if (exam?.promoteDay) return `Passed. Warrior ceremony on Day ${exam.promoteDay}.`;
        if (cat.age < minimumAge(cat)) return `Eligible for the exam at ${minimumAge(cat)} moons.`;
        const focus = trainingFocus(cat);
        if (exam?.retryDay > day) {
            const result = `Passed ${TESTS.length - exam.failedSkills.length} of ${TESTS.length} tests. Next attempt on Day ${exam.retryDay}.`;
            return focus ? `${result} Training focus: ${focus}.` : result;
        }
        return confident(cat) ? "ready for the next warrior exam." :
            `still building confidence for the exam. training focus: ${focus}.`;
    }

    function run({ cats, day, available, skill, chance, addPrey, remember, log, recordContact, highWater }) {
        const supervisor = SUPERVISOR_RANKS.map(rank =>
            cats.find(cat => cat.rank === rank && available(cat))).find(Boolean);
        const emergency = !supervisor && !cats.some(cat => cat.rank === "Warrior");
        if (!supervisor && !emergency) return [];

        const candidates = cats.filter(cat =>
            isCandidate(cat) && cat.age >= minimumAge(cat) && !cat.warriorExam?.promoteDay &&
            cat.discipline?.lastChoreDay !== day && (cat.warriorExam?.retryDay ?? 0) <= day &&
            (emergency || (confident(cat) && available(cat))));
        const descriptions = [];
        for (const [index, cat] of candidates.entries()) {
            const opponent = supervisor && (candidates[index % 2 ? index - 1 : index + 1] ?? supervisor);
            const failedSkills = [];
            const results = [];
            const climbSetup = opponent ? SensoryAccess.climbSetup(cat) : "";
            if (opponent) {
                // Sparring measures technique. A stronger opponent only raises the bar slightly.
                const pressure = Math.max(0, skill(opponent, "fighting") - skill(cat, "fighting")) * .015;
                const tests = [
                    ["hunting", .34, "caught prey", "came back empty-pawed"],
                    ["fighting", .40 - pressure, `showed good form while sparring with ${opponent.name}`, `struggled to keep good form against ${opponent.name}`],
                    ["climbing", .31, "climbed to the top of the tree and back down", "could not complete the climb and descent"],
                    ["swimming", highWater ? .16 : .26, "swam against the current at Glassriver Bend", "could not make headway at Glassriver Bend"]
                ];
                for (const [test, base, success, failure] of tests) {
                    const passed = chance(Math.min(.95, base + skill(cat, test) * .075));
                    if (!passed) failedSkills.push(test);
                    if (test === "hunting" && passed) addPrey(1);
                    results.push(passed ? success : failure);
                }
            }
            const passed = failedSkills.length <= 1;
            if (passed && !emergency) cat.respect = Math.min(100, (cat.respect ?? 50) + 3);
            cat.warriorExam = passed ? { promoteDay: day + 1 } : { retryDay: day + RETRY_DAYS, failedSkills };
            const description = emergency
                ? `${cat.name} was granted an exemption from the warrior exam because no warriors were available to supervise. The ceremony is tomorrow.`
                : `${cat.name} ${passed ? "passed" : "failed"} the warrior exam under ${supervisor.name} (${TESTS.length - failedSkills.length}/4). ${cat.name} ${new Intl.ListFormat("en").format(results)}. ${passed
                    ? "The warrior ceremony is tomorrow."
                    : `Training focus: ${trainingFocus(cat) ?? "steady practice"}. Next attempt on Day ${day + RETRY_DAYS}.`}${climbSetup ? ` ${climbSetup}` : ""}`;
            remember(cat, "warrior_exam", {
                description, importance: 3, participants: [...new Set([supervisor?.id, opponent?.id].filter(Boolean))]
            });
            if (opponent) recordContact([cat, ...new Set([opponent, supervisor])]);
            log("exam", description);
            descriptions.push({ cat, description });
        }
        return descriptions;
    }

    return { isCandidate, trainingFocus, startPracticeGoal, practiceGoal, recordPractice, practiceStatus, status, run };
})();
