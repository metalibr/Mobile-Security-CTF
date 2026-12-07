Java.perform(function () {
    var Log = Java.use("android.util.Log");
    var Toast = Java.use("android.widget.Toast");

    ["i","d","e","w","v"].forEach(function (m) {
        Log[m].overload("java.lang.String","java.lang.String").implementation = function (tag, msg) {
            if (/FLAG|CTF|MusicEngine/i.test(tag) || (msg && msg.indexOf("{") !== -1))
                console.log("[Log." + m + " tag=" + tag + "] " + msg);
            return this[m](tag, msg);
        };
    });

    Toast.makeText.overload("android.content.Context","java.lang.CharSequence","int").implementation = function (c, t, d) {
        var s = t ? t.toString() : "";
        if (s.indexOf("{") !== -1) console.log("[Toast] " + s);
        return this.makeText(c, t, d);
    };

    ["android.app.AlertDialog$Builder","androidx.appcompat.app.AlertDialog$Builder"].forEach(function (cn) {
        try {
            var B = Java.use(cn);
            B.setMessage.overload("java.lang.CharSequence").implementation = function (msg) {
                var s = msg ? msg.toString() : "";
                if (s.indexOf("{") !== -1) console.log("[AlertDialog] " + s);
                return this.setMessage(msg);
            };
        } catch (e) {}
    });

    console.log("[OK] monitor de flags ativo");
});
