## Drives every class of car the game and the website both have the same way, and writes
## where each goes to carCases.json, for tools/carCheck.mjs. Run it again whenever
## the game's physics or handling changes, from the game's folder:
##   <godot> --headless --path . --script <website>/tools/carCases.gd -- <website>/tools/carCases.json
extends SceneTree

const P = preload("res://scripts/car_physics.gd")
const CS = preload("res://scripts/car_setup.gd")
const TC = preload("res://scripts/track_colliders.gd")
const CLASSES := ["beginner", "club", "pro", "modified", "frontie", "mtc", "f1", "classic"]
const MTC_MOTOR := {"motor": "21.5T", "motorTiming": 58, "fdr": 5.2}
const MODIFIED_MOTOR := {"motor": "10.5T", "fdr": 5.5}


func _init() -> void:
	# Open floor, then a box of low barriers with a post and a corner marker in it.
	var walls := [PackedFloat64Array(), PackedFloat64Array(), PackedFloat64Array()]
	var box := [PackedFloat64Array([-6, -5, 6, -5, 0.03, 6, -5, 6, 5, 0.05, 6, 5, -6, 5, 0.04, -6, 5, -6, -5, 0.03]),
		PackedFloat64Array([3, 1.2, 0.03]), PackedFloat64Array([1.5, 0.3])]
	# And open floor with two flexible barriers to ride over, one with a bend in it.
	var strips := PackedFloat64Array([1.2, -3, 1.2, 0.4, 1.2, 0.4, 2, 3, 4, -4, 5, 4])
	var cases := []
	for cls: String in CLASSES:
		cases.append(run(cls, "open", CS.derive(CS.baseline(cls)), walls, 6))
		cases.append(run(cls, "sheet", CS.derive(CS.for_class(changed(), cls)), walls, 6))
		cases.append(run(cls, "tight", CS.derive(CS.for_class(tight(), cls)), walls, 6))
		cases.append(run(cls, "box", CS.derive(CS.baseline(cls)), box, 3))
		cases.append(run(cls, "strips", CS.derive(CS.baseline(cls)), walls + [strips], 3))
	# The motors they don't start with.
	cases.append(run("mtc", "motor", CS.derive(CS.for_class(MTC_MOTOR, "mtc")), walls, 6))
	cases.append(run("modified", "motor", CS.derive(CS.for_class(MODIFIED_MOTOR, "modified")), walls, 6))
	var file := FileAccess.open(OS.get_cmdline_user_args()[0], FileAccess.WRITE)
	file.store_string(JSON.stringify({"setup": changed(), "tight": tight(), "motor": {"mtc": MTC_MOTOR, "modified": MODIFIED_MOTOR}, "box": {"segments": Array(box[0]), "circles": Array(box[1]), "bumps": Array(box[2])}, "strips": Array(strips), "cases": cases}, " ", false, true) + "\n")
	quit()


## A sheet with much of it moved off the standard. (Not the rubber tyres: the website still has the old ones, issue 28 in the game's repo.)
static func changed() -> Dictionary:
	var s: Dictionary = CS.DEFAULT_SETUP.duplicate(true)
	s.merge({"fdr": 4.4, "punch": 6, "brakeStrength": 90, "dragBrake": 12, "frontWeight": 49, "caster": 5, "steeringRate": 92, "tyre": "medium", "motor": "17.5T"}, true)
	s.front.merge({"spring": 2.8, "shockOil": 400, "downstop": 6.5, "rollCentre": 2, "trackWidth": 189, "camber": -1.5}, true)
	s.rear.merge({"spring": 2.5, "shockOil": 500, "rideHeight": 5.4, "antiRollBar": 1.3, "toe": 2.5}, true)
	s.pan.merge({"sideSpring": 0.6, "rearBrake": 60, "ratio": 3.1, "podPivot": 1}, true)
	s.classic.merge({"tPlate": "stiff", "classicBrake": 70, "pinion": 24, "tyreKind": "rubber"}, true)
	return s


## Less steering than usual, the shortest MTC, and gears of its own.
static func tight() -> Dictionary:
	var s := changed()
	s.merge({"steeringAngle": 17.5, "mtcBase": 210, "gearPinion": 27, "gearSpur": 90, "fdr": 90.0 / 27.0 * 36.0 / 22.0}, true)
	s.pan.merge({"panPinion": 28, "panSpur": 84, "ratio": 3.0}, true)
	return s


func run(cls: String, what: String, s, walls: Array, seconds: int) -> Dictionary:
	var c := P.create_state(0, 0, 0)
	var g := TC.new(walls[0], walls[1], walls[2], walls[3] if walls.size() > 3 else PackedFloat64Array())
	var out := []
	for i in seconds * 500:
		var t := i / 500.0
		P.step_car(c, 1.0 if fmod(t, 1.4) < 0.9 else 0.0, 0.7 if fmod(t, 2.8) > 2.5 else 0.0, sin(t * 2.3) * 0.7 if t > 0.4 else 0.0, cls, 0.002, g, s)
		if i % 500 == 499:
			out.append([c.x, c.y, c.z, c.heading, c.forwardSpeed, c.roll, c.pitch, c.wheelSpin])
	return {"class": cls, "what": what, "ahead": P.ahead_of(cls, s), "out": out}
