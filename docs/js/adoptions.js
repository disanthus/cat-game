window.ClanAdoptions = (() => {
    const RETRY_DAYS = 10;

    function rescuerId(kit) {
        return kit?.rescuerId ?? kit?.memories?.find(memory => memory.event === "taken_in_by_clan")?.participants?.[0];
    }

    function canBeAdopted(kit) {
        return Boolean(kit?.alive && kit.rank === "Kit" && kit.age < 6 && !kit.parents?.length && rescuerId(kit));
    }

    function canParent(cat) {
        return Boolean(cat?.alive && cat.age >= 12 && !["Kit", "Apprentice", "Prisoner"].includes(cat.rank) &&
            !cat.quarantined);
    }

    function areMates(a, b) {
        return a.id !== b.id && a.relationships.mates?.includes(b.id) && b.relationships.mates?.includes(a.id);
    }

    function readyToDiscuss(kit, a, b, day) {
        const key = [a.id, b.id].sort().join(":");
        return day - (kit.adoptionTalks?.[key] ?? -Infinity) >= RETRY_DAYS;
    }

    function recordDecline(kit, a, b, day) {
        (kit.adoptionTalks ??= {})[[a.id, b.id].sort().join(":")] = day;
    }

    function willingness(cat, mate, kit, cats, scarce) {
        const temperament = {
            helpful: .23, gentle: .21, loyal: .18, patient: .14, playful: .11,
            wary: -.16, ambitious: -.13, stubborn: -.09, proud: -.04
        }[cat.personality] ?? 0;
        const nurseryKits = cats.filter(other => other.age < 6 && other.parents?.includes(cat.id)).length;
        const partner = mate ? (Relationships.relationship(cat, mate) - 55) * .004 +
            (Relationships.trustToward(cat, mate) - 50) * .003 : 0;
        const connection = cat.id === rescuerId(kit) ? .19 : 0;
        const readiness = .52 + temperament + partner + connection - nurseryKits * .12 -
            (cat.pregnancy ? .16 : 0) - (scarce ? .20 : 0);
        return Math.max(.05, Math.min(.95, readiness));
    }

    return { rescuerId, canBeAdopted, canParent, areMates, readyToDiscuss, recordDecline, willingness };
})();
