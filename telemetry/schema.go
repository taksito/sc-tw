package main

// 遊戲遙測串流（sc.game.telemetry.v1）的欄位表。
// 欄位名稱與順序依官方 API 文件；編號經社群工具驗證到 vehicle.quantum_travel.spool_ratio，
// 標 guess 的欄位是照官方文件順序推定，型別不符時解碼器會略過，不會顯示錯的值。

type kind int

const (
	kBool kind = iota
	kInt
	kFloat
	kDouble
	kString
	kEnum
	kMsg
)

type field struct {
	name     string
	kind     kind
	msg      schema
	enum     []string
	repeated bool
	optional bool // 沒送出時不補預設值
	guess    bool
}

type schema map[int]field

func b(n string) field             { return field{name: n, kind: kBool} }
func i(n string) field             { return field{name: n, kind: kInt} }
func f(n string) field             { return field{name: n, kind: kFloat} }
func s(n string) field             { return field{name: n, kind: kString} }
func e(n string, v []string) field { return field{name: n, kind: kEnum, enum: v} }
func m(n string, sc schema) field  { return field{name: n, kind: kMsg, msg: sc, optional: true} }
func (x field) many() field        { x.repeated = true; return x }
func (x field) opt() field         { x.optional = true; return x }
func (x field) guessed() field     { x.guess = true; return x }

var (
	locomotion = []string{"", "on_foot", "eva", "seated"}
	crewRole   = []string{"", "pilot", "gunner", "crew"}
	vehType    = []string{"", "spaceship", "ground", "gravlev", "boat"}
	masterMode = []string{"", "nav", "scm", "stealth"}
	deploy     = []string{"", "retracted", "deploying", "deployed", "retracting"}
	doorOpen   = []string{"", "opened", "closed"}
	lamp       = []string{"", "nominal", "off", "minor_flashing", "minor_on", "major_flashing", "major_on"}
	cmType     = []string{"", "decoy", "noise"}
	evType     = []string{"", "spawn", "dead", "enter_seat", "leave_seat", "respawn", "downed"}
	qtState    = []string{"", "off", "idle", "aligning", "traveling", "cooldown"}
)

var (
	gauge = schema{1: f("current"), 2: f("max")}
	avail = schema{1: b("enabled"), 2: b("active")}

	locationName = schema{1: s("id"), 2: s("display_name")}

	contract = schema{
		1: i("revision"),
		2: m("details", schema{
			1: s("contract_id"), 2: s("title"), 3: s("giver_name"),
			4: m("current_objective", schema{1: s("text")}),
			5: i("objectives_completed"), 6: i("objectives_total"),
			7: i("ends_at_unix_ms").opt(),
		}),
	}

	actor = schema{
		1: m("vitals", schema{
			1: m("health", gauge), 2: m("oxygen", gauge), 3: m("hunger", gauge), 4: m("thirst", gauge),
			5: m("body_temperature", gauge), 7: f("heart_rate"), 8: f("gravity"), 9: f("pressure"),
			10: i("intoxication_level"),
		}),
		2: m("state", schema{
			1: e("locomotion", locomotion), 2: e("crew_role", crewRole), 3: s("seat_name"), 4: i("uec_balance"),
			6: m("location", schema{
				1: m("hierarchy", locationName).many(),
				2: m("jurisdiction", locationName),
				3: b("armistice_zone"),
			}).guessed(),
			7: m("tracked_contract", contract).guessed(),
			8: i("crime_stat").opt().guessed(),
			9: s("player_name").opt().guessed(),
		}),
		3: m("environment", schema{
			1: f("external_temperature"), 2: f("ambient_radiation_rate"), 3: b("breathable_atmosphere"),
		}),
	}

	annunciators = schema{
		1: e("pwr", lamp), 2: e("wpn", lamp), 3: e("thr", lamp), 4: e("shld", lamp), 5: e("cool", lamp),
		6: e("qdrv", lamp), 7: e("radr", lamp), 8: e("prox", lamp), 9: e("hit", lamp), 10: e("misl", lamp),
	}

	flight = schema{
		1: m("state", schema{
			1: b("is_landed"), 2: e("gear", deploy).opt(), 3: e("vtol", deploy).opt(), 4: e("transformation", deploy).opt(),
		}),
		2: m("settings", schema{
			1: m("ifcs_coupled", avail), 2: m("ifcs_esp", avail), 3: m("ifcs_gravity_compensation", avail),
			4: m("ifcs_g_safe", avail), 5: m("ifcs_cruise_mode", avail), 7: m("ifcs_speed_limiter", avail),
			8: m("ifcs_proximity_assist", avail), 10: m("ifcs_stability", avail), 16: m("ifcs_wind_compensation", avail),
		}),
		3: m("instruments", schema{
			1: f("speed"), 2: f("hydrogen_fuel"), 3: f("quantum_fuel").opt(), 4: m("g_meter", gauge),
			5: m("boost", schema{1: b("engaged"), 2: f("output"), 3: f("reserves"), 4: b("critical")}),
			6: f("altitude").opt(), 7: f("radar_altitude"), 8: f("vertical_speed_indicator"),
			9: f("atmospheric_density"), 10: f("heading"),
		}),
	}

	vehicle = schema{
		2: m("state", schema{
			1: s("name"), 2: s("class_name"), 3: s("manufacturer"), 4: e("type", vehType), 5: b("lights_enabled"),
			6: m("doors", schema{1: e("open_state", doorOpen)}),
			7: m("annunciators", annunciators),
			8: m("flight", flight),
			9: m("power", schema{
				1: b("powerplants"), 2: b("engines"), 3: b("weapons"), 4: b("coolers"), 5: b("life_support"),
				6: b("gravity_generators"), 7: b("sensors"), 8: b("shield_generators"), 9: b("shield_emitters"),
			}),
			// faces 順序：前、後、左、右
			10: m("shields", schema{1: f("level"), 2: f("faces").many()}),
			11: f("health").opt(),
			12: m("master_mode", schema{1: e("mode", masterMode), 2: b("spooled")}),
			13: m("quantum_travel", schema{
				1: e("state", qtState), 2: f("spool_ratio"),
				3: f("calibration_ratio").guessed(),
				4: m("destination", locationName).guessed(),
				5: f("eta_seconds").opt().guessed(),
				6: {name: "remaining_distance_m", kind: kDouble, optional: true, guess: true},
			}),
		}),
	}

	weapons = schema{
		1: m("settings", schema{4: b("staggered_fire"), 8: b("gimbals_locked")}),
		2: i("preset_index"), 3: s("preset_name"),
		4: m("weapons", schema{1: s("name"), 2: b("is_powered"), 3: b("ready_to_fire"), 4: b("contained_in_preset")}).many(),
		5: m("countermeasures", schema{1: e("type", cmType), 2: i("amount")}).many(),
	}

	gameFrame = schema{
		1: i("state"), 2: b("menu_open"), 3: s("game_mode"),
		4: m("debug", schema{
			1: f("fps"), 2: f("frame_time_ms"), 3: f("main_thread_ms"), 4: f("render_thread_ms"), 5: f("gpu_ms").opt(),
		}),
	}

	streamResponse = schema{
		3: m("vehicle", vehicle),
		4: m("weapons", weapons),
		5: m("events", schema{1: m("events", schema{1: e("type", evType)}).many()}),
		6: m("actor", actor),
		9: m("game", gameFrame).guessed(),
	}
)
