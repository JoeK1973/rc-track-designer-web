## Makes the gates a lap has to go through (lap_gates.gd) on some indoor tracks, drives a few
## laps through them, and writes it all to lapGateCases.json, for tools/lapGatesCheck.mjs. Run it
## again whenever the game's change, from the game's folder:
##   <godot> --headless --path . --script <website>/tools/lapGateCases.gd -- <website>/tools/lapGateCases.json res://tracks/sample.json <website>/tools/lapGateTrack.json
extends SceneTree

const LapGates = preload("res://scripts/lap_gates.gd")


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	var main = load("res://main.tscn").instantiate()
	root.add_child(main)
	for i in 5:
		await process_frame
	var args := OS.get_cmdline_user_args()
	var out := []
	for path in args.slice(1):
		for t: Dictionary in main.TrackLoader.load_file(path):
			main._start_session({"track": t, "mode": "open", "minutes": 5, "speed_class": "club"})
			main._join_field_thread()
			main._take_gates()
			if main.gates.ok:
				out.append(_case(main, t))
	var file := FileAccess.open(args[0], FileAccess.WRITE)
	file.store_string(JSON.stringify(out, "", false, true) + "\n")
	quit()


func _case(main, t: Dictionary) -> Dictionary:
	var g = main.gates
	var b = main.built
	var n: int = g.points.size()
	var gates := []
	for k in g.at.size():
		gates.append([g.at[k], g.ends[k * 2].x, g.ends[k * 2].y, g.ends[k * 2 + 1].x, g.ends[k * 2 + 1].y])
	var half: int = g.at[g.at.size() / 2]
	var quarter: int = g.at[g.at.size() / 4]
	var drives := [
		_drive(g, "whole", 0.0, []),
		_drive(g, "to one side", 0.3, []),
		_drive(g, "to the other", -0.3, []),
		_drive(g, "half missed", 0.0, [[quarter + 3, half + 3]]),
		_drive(g, "missed, then gone back for", 0.0, [[half + 3, quarter + 3], [quarter + 3, half + 3]]),
	]
	# Put down by the marshal beside each gate it hadn't got to: which count as going through it.
	var puts := []
	for k in g.at.size():
		for off: Vector2 in [Vector2(0.1, 0), Vector2(-0.1, 0), Vector2(0.4, 0.2), Vector2(0.7, 0)]:
			g.begin()
			g.done = k
			var p: Vector2 = g.points[g.at[k]] + g.ways[k] * off.x + g.ways[k].orthogonal() * off.y
			g.put_at(p)
			puts.append([k, p.x, p.y, g.done])
	return {"puts": puts, "name": t.name, "length": main.track_length, "width": main.track_width,
		"segments": Array(b.segments), "strips": Array(b.strips), "circles": Array(b.circles),
		"line": [b.line_ax, b.line_ay, b.line_bx, b.line_by, b.line_cx, b.line_cy, b.line_dx, b.line_dy],
		"points": Array(g.points).map(func(p: Vector2) -> Array: return [p.x, p.y]), "gates": gates, "drives": drives}


## Round the racing line, this far to its side; at each jump's first point it's put at the second, once.
func _drive(g, what: String, off: float, jumps: Array) -> Dictionary:
	var n: int = g.points.size()
	var path := []
	var i: int = (g.start + 1) % n
	var left := jumps.duplicate()
	while path.size() < n * 3:
		var side: Vector2 = Vector2(-g._way(i).y, g._way(i).x) * off
		# (between two of its points: a step that ends right on a gate could be called either way)
		var p: Vector2 = g.points[i].lerp(g.points[(i + 1) % n], 0.37) + side
		path.append([p.x, p.y])
		if i == (g.start - 2 + n) % n:
			break
		if not left.is_empty() and i == left[0][0] % n:
			i = left[0][1] % n
			left.pop_front()
		else:
			i = (i + 1) % n
	g.begin()
	var said := []
	for k in range(1, path.size()):
		var to := Vector2(path[k][0], path[k][1])
		var now: bool = g.moved(Vector2(path[k - 1][0], path[k - 1][1]), to)
		var back = g.back_to(to)
		said.append([g.done, g.cut, now, null if back == null else [back.x, back.y, back.heading]])
	var out := {"what": what, "path": path, "said": said, "round": g.round()}
	g.begin()
	return out
