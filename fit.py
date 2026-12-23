"""Lecteur FIT minimal : points (message 20) et tours (message 19)."""
import io
import struct
import zipfile

TYPES = {0: "B", 1: "b", 2: "B", 3: "h", 4: "H", 5: "i", 6: "I", 8: "f", 9: "d",
         10: "B", 11: "H", 12: "I", 13: "B", 14: "q", 15: "Q", 16: "Q"}
INVALID = {"B": 0xFF, "b": 0x7F, "h": 0x7FFF, "H": 0xFFFF, "i": 0x7FFFFFFF, "I": 0xFFFFFFFF,
           "q": 2**63 - 1, "Q": 2**64 - 1}


def messages(data, wanted=(19, 20)):
    header = data[0]
    size = struct.unpack_from("<I", data, 4)[0]
    if data[8:12] != b".FIT":
        raise ValueError("ce n'est pas un fichier FIT")
    pos, end, local, stamp = header, header + size, {}, 0
    while pos < end:
        head = data[pos]
        pos += 1
        if head & 0x80:  # horodatage compressé
            number, offset = (head >> 5) & 3, head & 31
            stamp = (stamp & ~31) + offset + (32 if offset < (stamp & 31) else 0)
        else:
            number = head & 15
            if head & 0x40:  # définition
                order = ">" if data[pos + 1] else "<"
                kind = struct.unpack_from(order + "H", data, pos + 2)[0]
                count = data[pos + 4]
                pos += 5
                fields = [tuple(data[pos + 3 * i:pos + 3 * i + 3]) for i in range(count)]
                pos += 3 * count
                extra = 0
                if head & 0x20:  # champs développeur, ignorés
                    n = data[pos]
                    extra = sum(data[pos + 2 + 3 * i] for i in range(n))
                    pos += 1 + 3 * n
                local[number] = (order, kind, fields, extra)
                continue
        order, kind, fields, extra = local[number]
        values = {}
        for num, length, base in fields:
            code = TYPES.get(base & 31)
            if code and length == struct.calcsize(code):
                value = struct.unpack_from(order + code, data, pos)[0]
                if value != INVALID.get(code) and value == value:
                    values[num] = value
            pos += length
        pos += extra
        if 253 in values:
            stamp = values[253]
        elif head & 0x80:
            values[253] = stamp
        if kind in wanted:
            yield kind, values


def read(path, limit=600):
    """Séries pour les graphes et liste des tours."""
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".fit"))
        data = z.read(name)
    points, laps = [], []
    for kind, v in messages(data):
        if kind == 19:
            laps.append({"s": v.get(8, v.get(7, 0)) / 1000, "m": v.get(9, 0) / 100, "hr": v.get(15),
                         "hr_max": v.get(16), "up": v.get(21), "repos": v.get(23) == 1})
        elif 253 in v:
            alt = v.get(78, v.get(2))
            speed = v.get(73, v.get(6))
            points.append({"t": v[253], "d": v[5] / 100 if 5 in v else None, "hr": v.get(3),
                           "v": speed / 1000 if speed is not None else None,
                           "alt": alt / 5 - 500 if alt is not None else None,
                           "lat": v[0] * 180 / 2**31 if 0 in v else None,
                           "lon": v[1] * 180 / 2**31 if 1 in v else None})
    if not points:
        return {"points": [], "laps": laps}
    first, step = points[0]["t"], max(1, len(points) // limit)

    def mean(group, key, digits):
        values = [p[key] for p in group if p[key] is not None]
        return round(sum(values) / len(values), digits) if values else None

    out = []
    for i in range(0, len(points), step):
        group = points[i:i + step]
        around = points[max(0, i - 5):i + step + 5]  # la vitesse instantanée est bruitée
        out.append([group[0]["t"] - first, mean(group, "d", 0), mean(group, "hr", 0), mean(around, "v", 2),
                    mean(group, "alt", 1), mean(group, "lat", 5), mean(group, "lon", 5)])
    return {"points": out, "laps": laps}
