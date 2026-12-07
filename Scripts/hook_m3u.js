function instalar() {
    var qy3 = Java.use("qy3");
    var B64 = Java.use("android.util.Base64");
    var JStr = Java.use("java.lang.String");

    B64.decode.overload("java.lang.String", "int").implementation = function (s, flags) {
        if (s && s.length < 60) {
            try {
                var out = this.decode(s, flags);
                var txt = JStr.$new(out).toString();
                console.log("[B64] in='" + s + "' (len " + s.length + ") -> '" + txt + "'");
                return out;
            } catch (e) {
                console.log("[B64] in='" + s + "' -> ERRO decode: " + e);
                throw e;
            }
        }
        return this.decode(s, flags);
    };

    qy3.z.overloads.forEach(function (ov) {
        ov.implementation = function (line, apiKey) {
            var r = ov.call(this, line, apiKey);
            if (line && line.indexOf("EXT-X-KEY") !== -1) {
                var o = qy3.o.value;
                console.log("[z] linha-chave processada | o = " + (o ? "SET len " + o.length : "null"));
            }
            return r;
        };
    });

    qy3.i.overloads.forEach(function (ov) {
        ov.implementation = function () {
            var r = ov.call(this);
            if (r && r.length > 0) console.log("[i] FLAG retornada: '" + r + "'");
            return r;
        };
    });
    console.log("[OK] hooks instalados");
    return true;
}

var pronto = false;
var t = setInterval(function () {
    Java.perform(function () {
        if (pronto) return;
        try { if (instalar()) { pronto = true; clearInterval(t); } }
        catch (e) { }
    });
}, 500);
