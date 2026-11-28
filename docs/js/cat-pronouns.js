window.CatPronouns = (() => {
    const female = { subject: "she", object: "her", possessive: "her", independent: "hers", reflexive: "herself" };
    const male = { subject: "he", object: "him", possessive: "his", independent: "his", reflexive: "himself" };
    const unknown = { subject: "they", object: "them", possessive: "their", independent: "theirs", reflexive: "themselves" };

    function get(cat) {
        if (cat?.sex === "female") return female;
        if (cat?.sex === "male") return male;
        return unknown;
    }

    function format(text, resolveCat) {
        return text.replace(/\{(\w+)(?::(\w+))?\}/g, (token, role, form) => {
            const cat = resolveCat(role);
            if (!form) return cat?.name ?? token;
            const pronoun = Object.hasOwn(unknown, form.toLowerCase()) && get(cat)[form.toLowerCase()];
            if (!pronoun) return token;
            return form[0] === form[0].toUpperCase()
                ? pronoun[0].toUpperCase() + pronoun.slice(1) : pronoun;
        });
    }

    return { get, format };
})();
