/*
===========================================================================
Facial animation for Ghoul2 models with face bones: lipsync, expressions, blinking.

A model opts in with ext_data/faces/<model folder>.face (written by tools/face, see
docs/FACE_SYSTEM.md). The file lists the face bones with their base pose and a set of
named poses, each a small local rotation (axis * angle, radians) and translation per bone:

    face 1
    bone <name> <12 floats: base pose 3x4>
    pose <name>
    <bone> rx ry rz tx ty tz
    end

Mouth shapes use Rhubarb Lip Sync's letters: A (M B P), B (most consonants), C (E), D (A),
E (O), F (OO W), G (F V), H (L), X (rest). Other poses are expressions (angry, smirk, ...)
plus "blink".

Lipsync: when a voice sound starts on an entity (any CHAN_VOICE* channel), the file
"<sound path without extension>.lip" is loaded if it exists (Rhubarb TSV: "seconds<TAB>shape").
Without one, the mouth follows the voice volume instead.

Console / cutscene commands:
    faceexpr <who> <pose> [weight 1] [seconds 0 = hold] [blend ms 250]   ("faceexpr <who> none" clears)
    facelip  <who> <sound path>      play a voice line on someone with lipsync
    facelook <who> <who2|off>        point someone's eyes and head at someone
<who> is "player", an entity number, or a targetname / NPC_targetname / script_targetname.
===========================================================================
*/

#include "cg_headers.h"
#include "cg_media.h"
#include "../game/ghoul2_shared.h"
#include <algorithm>
#include <string>
#include <vector>
#include <unordered_map>
#include <cmath>
#include <cstdlib>
#include <cctype>

namespace
{
	struct FaceBone
	{
		std::string name;
		float base[3][4];
		float inv[3][4];
	};
	struct FacePoseKey
	{
		int bone;
		float r[3];
		float t[3];
	};
	struct FaceDef
	{
		bool valid = false;
		std::vector<FaceBone> bones;
		std::unordered_map<std::string, std::vector<FacePoseKey>> poses;
	};

	constexpr int NUM_VISEMES = 9;
	const char* const k_visemes[NUM_VISEMES] = { "A", "B", "C", "D", "E", "F", "G", "H", "X" };

	struct LipKey
	{
		int ms;
		int shape;
	};
	struct FaceState
	{
		std::vector<LipKey> lip;
		int lipStart = 0;
		int lipEnd = 0;
		float vis[NUM_VISEMES] = { 0, 0, 0, 0, 0, 0, 0, 0, 1 };
		float visV[NUM_VISEMES] = { 0 };							// jaw spring velocity (visDynamics)
		float visL[NUM_VISEMES] = { 0, 0, 0, 0, 0, 0, 0, 0, 1 };	// lip spring weights
		float visLV[NUM_VISEMES] = { 0 };
        float alar[2][3] = {};
		std::string expr;
		float exprW = 0, exprTarget = 0, exprRate = 4;
		int exprUntil = 0;
		int nextBlink = 0;
		int blinkStart = -1000;
		int lastTime = 0;
		std::string model;
		std::string glm;
		std::vector<int> boneIndex;
		int boneModel = -1;

		// --- face life (idle behaviour)
		bool lifeInit = false;
		bool idleOff = false;
		std::string profileName;			// forced profile ("faceidle <who> <profile>"), else by model
		unsigned rng = 1;
		int blinkLen = 150;
		int secondBlink = 0;				// time of a queued double blink
		float blinkDepth = 1.0f;
		std::string mood, moodPrev;
		float moodW = 0, moodPrevW = 0, moodTarget = 0;
		int moodUntil = 0;
		float phase[4] = { 0, 0, 0, 0 };	// micro-motion noise phases
		float tension = 0;
		float eyeOff[2] = { 0, 0 };			// idle eye offset (pitch, yaw), degrees
		bool eyeForce = false;				// Cinematic Studio eye posing: these angles instead of idle gaze
		float eyeForceAng[2] = { 0, 0 };
		float eyeGoal[2] = { 0, 0 };
		float eyeTau = 0.012f;				// ease of the running idle saccade, from its size (SaccadeTau)
		float verg = 0;						// inward turn of each eye toward a near look target, degrees
		int nextSaccade = 0, glanceUntil = 0;
		// emphasis while talking
		float emphasis = 0;
		int lastViseme = 8;
		int lastVol = 0;
		// expression cues inside the .lip file ("e <sec> <pose> [weight] [blend ms]")
		struct Cue { int ms; std::string pose; float w; int blend; };
		std::vector<Cue> cues;
		size_t nextCue = 0;
		// Face9 Direct (<sound>.dir): eye / brow layer, head direction, gaze and look-at
		struct DCue { int ms; char kind; std::vector<std::string> a; };
		std::vector<DCue> dcues;
		size_t nextD = 0;
		std::string exprPrev; float exprPrevW = 0;			// expressions cross-fade instead of popping
		std::string layer, layerPrev; float layerW = 0, layerTarget = 0, layerRate = 3, layerPrevW = 0;
		float dGoal[3] = { 0, 0, 0 }, hBase[3] = { 0, 0, 0 }, dd[3] = { 0, 0, 0 }, dv[3] = { 0, 0, 0 }, dW = 6.0f, heldK = 1.0f;
		bool gazeOn = false; float gGoal[2] = { 0, 0 }, gg[2] = { 0, 0 }, gTau = 0.05f;
		float gLook[2] = { 0, 0 };			// the share of gg that comes from a look-at, still fading after it ends
		int lookEnt = -1; float lookHeadMs = 600;
		// head life: a damped spring per axis (pitch, yaw, roll; degrees) for slow drift,
		// breathing and gaze follow, and a stiffer one for speech beats (nods)
		float head[3] = { 0, 0, 0 }, headVel[3] = { 0, 0, 0 };
		float beat[3] = { 0, 0, 0 }, beatVel[3] = { 0, 0, 0 }, beatGoal[3] = { 0, 0, 0 };
		int beatUntil = 0;
		float hphase[8] = { 0, 0, 0, 0, 0, 0, 0, 0 };
		float talkLift = 0;
		float shift[3] = { 0, 0, 0 };		// held head attitude, changed at phrase starts and on beats
		int nextShift = 0, lastQuiet = 0;
		int aheadViseme = 8;				// viseme headLead seconds ahead in the lip track
		float asym = 0, asymGoal = 0;		// which mouth corner pulls (0 right .. 1 left), follows the head attitude
		float sp[3] = { 0, 0, 0 }, sv[3] = { 0, 0, 0 };	// held shift on its own spring
		float talkE = 0, jit[3] = { 0, 0, 0 };				// syllable-rate head motion
		bool wasSpeaking = false;
		int speakSince = 0, quietSince = 0, lastBlinkAt = -100000;
		bool pauseBlinked = false;
	};

	struct FaceProfile
	{
		std::vector<std::pair<std::string, float>> moods;	// pose, relative frequency ("neutral" = none)
		float moodStrength = 0.35f;
		float moodHold[2] = { 4, 10 };
		float blinkGap[2] = { 2.0f, 6.0f };
		float doubleBlink = 0.12f;
		float halfBlink = 0.10f;
		// Whole blink in ms. High-speed film: 76 ms to close, 58 ms shut, 97 % open again after 299 ms;
		// viewers liked 7-9 frames at 30 fps best. The old 120-190 ms showed only 4-5 frames.
		float blinkLen[2] = { 200, 300 };
		float vergence = 1.0f;			// how far both eyes turn in on a near look target: 0 off, 1 real, -1 mirrored
		float saccadeGap[2] = { 0.6f, 2.5f };
		float saccadeSize = 3.0f;		// degrees, small idle eye drift
		float glance = 0.12f;			// chance a saccade is a bigger glance
		float glanceSize = 14.0f;
		float micro = 0.12f;			// brow / lid noise amount
		std::string combatPose = "focus";
		float combatMax = 0.6f;
		float combatRise = 0.6f, combatFall = 0.12f;	// per second
		float talkEmphasis = 0.5f;		// brow lift on stressed syllables
		// head life (degrees). Set headDrift 0 0 0 and nod 0 to turn it off for a character.
		float headDrift[3] = { 0.9f, 1.4f, 0.7f };	// slow wander: pitch, yaw, roll
		float breath = 0.3f, breathRate = 0.24f;	// pitch amplitude, cycles per second
		float nod = 1.8f;							// speech beat on stressed syllables
		float headTalk = 1.5f;						// drift multiplier while talking
		float headFollow = 0.3f;					// share of a big eye move the head follows
		float pauseBlink = 0.35f;					// chance to blink in a pause inside a line
		// held head shifts (yaw, pitch, roll degrees) at phrase starts and on stressed beats,
		// no sooner than shiftGap seconds apart. Tuned against filmed dialogue close-ups:
		// head wobble std about 2.3 deg yaw, 0.8 pitch, 0.6 roll while talking.
		float headShift[3] = { 7.0f, 2.2f, 2.4f };
		float shiftGap[2] = { 0.9f, 2.2f };
		float headLead = 0.12f;		// head gestures read the lip track this far ahead (they lead the voice)
		float mouthAsym = 0.0f;		// weight of side_l / side_r (one corner lifts) riding with head shifts
		float shiftHz = 1.1f;		// spring rate of the held head shifts
		float speechJitter = 0.0f;	// degrees of 1.5-3.4 Hz head motion, scaled by mouth opening headLead ahead
		// weighted mouth: <jaw hz> <contact hz> <lip hz> <lip damping>. 0 keeps the old 45 ms first-order blend.
		// The jaw (and teeth, tongue, cheeks) and the lips each ride a spring, so strokes speed up and slow
		// down like a moving mass; lip closures (A, G), rest and bilabial releases use the faster contact rate.
		float visDyn[4] = { 0, 0, 0, 0 };
	};
	std::unordered_map<std::string, FaceProfile> g_profiles;
	bool g_profilesLoaded = false;

	std::unordered_map<std::string, FaceDef> g_faceDefs;
	std::unordered_map<int, std::string> g_soundNames;
	FaceState g_face[MAX_GENTITIES];

	void InvertBone(const float m[3][4], float out[3][4])
	{
		// general 3x3 inverse (the base pose can carry a uniform scale)
		const float a = m[0][0], b = m[0][1], c = m[0][2];
		const float d = m[1][0], e = m[1][1], f = m[1][2];
		const float g = m[2][0], h = m[2][1], i = m[2][2];
		const float A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
		float det = a * A + b * B + c * C;
		if (std::fabs(det) < 1e-12f) det = 1e-12f;
		const float id = 1.0f / det;
		float r[3][3] = {
			{ A * id, -(b * i - c * h) * id, (b * f - c * e) * id },
			{ B * id, (a * i - c * g) * id, -(a * f - c * d) * id },
			{ C * id, -(a * h - b * g) * id, (a * e - b * d) * id } };
		for (int y = 0; y < 3; y++)
		{
			for (int x = 0; x < 3; x++) out[y][x] = r[y][x];
			out[y][3] = -(r[y][0] * m[0][3] + r[y][1] * m[1][3] + r[y][2] * m[2][3]);
		}
	}

	void Mul34(const float a[3][4], const float b[3][4], float o[3][4])
	{
		for (int y = 0; y < 3; y++)
		{
			for (int x = 0; x < 4; x++)
			{
				o[y][x] = a[y][0] * b[0][x] + a[y][1] * b[1][x] + a[y][2] * b[2][x] + (x == 3 ? a[y][3] : 0.0f);
			}
		}
	}

	const char* NextToken(const char*& p)
	{
		static char tok[256];
		while (*p == ' ' || *p == '\t' || *p == '\r') p++;
		int n = 0;
		while (*p && *p != ' ' && *p != '\t' && *p != '\r' && *p != '\n' && n < 255) tok[n++] = *p++;
		tok[n] = 0;
		return tok;
	}

	void NextLine(const char*& p)
	{
		while (*p && *p != '\n') p++;
		if (*p) p++;
	}

	const FaceDef& LoadDef(const std::string& model)
	{
		auto it = g_faceDefs.find(model);
		if (it != g_faceDefs.end()) return it->second;
		FaceDef& def = g_faceDefs[model];
		char* buf = nullptr;
		const std::string path = "ext_data/faces/" + model + ".face";
		if (gi.FS_ReadFile(path.c_str(), reinterpret_cast<void**>(&buf)) <= 0 || !buf)
		{
			Com_Printf("face: no %s\n", path.c_str());
			return def;
		}
		std::unordered_map<std::string, int> byName;
		std::vector<FacePoseKey>* pose = nullptr;
		const char* p = buf;
		while (*p)
		{
			const char* t = NextToken(p);
			if (!t[0] || t[0] == '#' || (t[0] == '/' && t[1] == '/'))
			{
				NextLine(p);
				continue;
			}
			std::string w = t;
			if (w == "bone")
			{
				FaceBone b;
				b.name = NextToken(p);
				for (int y = 0; y < 3; y++)
					for (int x = 0; x < 4; x++) b.base[y][x] = static_cast<float>(atof(NextToken(p)));
				InvertBone(b.base, b.inv);
				byName[b.name] = static_cast<int>(def.bones.size());
				def.bones.push_back(b);
			}
			else if (w == "pose")
			{
				pose = &def.poses[NextToken(p)];
			}
			else if (w == "end")
			{
				pose = nullptr;
			}
			else if (w != "face" && pose)
			{
				auto bi = byName.find(w);
				FacePoseKey k{};
				k.bone = bi == byName.end() ? -1 : bi->second;
				for (int j = 0; j < 3; j++) k.r[j] = static_cast<float>(atof(NextToken(p)));
				for (int j = 0; j < 3; j++) k.t[j] = static_cast<float>(atof(NextToken(p)));
				if (k.bone >= 0) pose->push_back(k);
			}
			NextLine(p);
		}
		gi.FS_FreeFile(buf);
		def.valid = !def.bones.empty();
		if (!def.valid) Com_Printf("face: %s has no bones\n", path.c_str());
		if (def.valid)
		{
			Com_Printf("face: %s, %d bones, %d poses\n", model.c_str(), static_cast<int>(def.bones.size()),
				static_cast<int>(def.poses.size()));
		}
		return def;
	}

	std::string ModelFolder(const CGhoul2Info& g2)
	{
		// models/players/<folder>/model.glm
		std::string f = g2.mFileName;
		const size_t e = f.find_last_of('/');
		if (e == std::string::npos) return f;
		const size_t s = f.find_last_of('/', e - 1);
		return f.substr(s == std::string::npos ? 0 : s + 1, e - (s == std::string::npos ? 0 : s + 1));
	}

	int VisemeIndex(const char c)
	{
		for (int i = 0; i < NUM_VISEMES; i++)
			if (k_visemes[i][0] == c) return i;
		return NUM_VISEMES - 1;
	}

	bool LoadDir(const std::string& soundPath, std::vector<FaceState::DCue>& out)
	{
		out.clear();
		std::string base = soundPath;
		const size_t dot = base.find_last_of('.');
		const size_t slash = base.find_last_of('/');
		if (dot != std::string::npos && (slash == std::string::npos || dot > slash)) base = base.substr(0, dot);
		char* buf = nullptr;
		if (gi.FS_ReadFile((base + ".dir").c_str(), reinterpret_cast<void**>(&buf)) <= 0 || !buf) return false;
		const char* p = buf;
		while (*p)
		{
			const char* t = NextToken(p);
			if ((t[0] == 'l' || t[0] == 'h' || t[0] == 'g' || t[0] == 'k' || t[0] == 'b') && t[1] == 0)
			{
				FaceState::DCue c;
				c.kind = t[0];
				c.ms = static_cast<int>(atof(NextToken(p)) * 1000.0f);
				for (const char* a = NextToken(p); a[0]; a = NextToken(p)) c.a.emplace_back(a);
				out.push_back(c);
			}
			NextLine(p);
		}
		gi.FS_FreeFile(buf);
		std::stable_sort(out.begin(), out.end(), [](const FaceState::DCue& x, const FaceState::DCue& y) { return x.ms < y.ms; });
		return !out.empty();
	}

	bool LoadLip(const std::string& soundPath, std::vector<LipKey>& out, int& lengthMs, std::vector<FaceState::Cue>* cues = nullptr)
	{
		std::string base = soundPath;
		const size_t dot = base.find_last_of('.');
		const size_t slash = base.find_last_of('/');
		if (dot != std::string::npos && (slash == std::string::npos || dot > slash)) base = base.substr(0, dot);
		char* buf = nullptr;
		if (gi.FS_ReadFile((base + ".lip").c_str(), reinterpret_cast<void**>(&buf)) <= 0 || !buf) return false;
		out.clear();
		if (cues) cues->clear();
		const char* p = buf;
		while (*p)
		{
			const char* t = NextToken(p);
			if (t[0] == 'e' && t[1] == 0 && cues)
			{
				FaceState::Cue c;
				c.ms = static_cast<int>(atof(NextToken(p)) * 1000.0f);
				c.pose = NextToken(p);
				const char* w = NextToken(p);
				c.w = w[0] ? static_cast<float>(atof(w)) : 1.0f;
				const char* b = NextToken(p);
				c.blend = b[0] ? atoi(b) : 300;
				cues->push_back(c);
			}
			else if (t[0] && t[0] != '#')
			{
				const float sec = static_cast<float>(atof(t));
				const char* s = NextToken(p);
				out.push_back({ static_cast<int>(sec * 1000.0f), VisemeIndex(s[0]) });
			}
			NextLine(p);
		}
		gi.FS_FreeFile(buf);
		lengthMs = out.empty() ? 0 : out.back().ms;
		return !out.empty();
	}

	gentity_t* FindWho(const char* who)
	{
		if (!Q_stricmp(who, "player")) return &g_entities[0];
		if (who[0] >= '0' && who[0] <= '9')
		{
			const int n = atoi(who);
			return n >= 0 && n < MAX_GENTITIES && g_entities[n].inuse ? &g_entities[n] : nullptr;
		}
		for (int i = 0; i < MAX_GENTITIES; i++)
		{
			gentity_t* e = &g_entities[i];
			if (!e->inuse) continue;
			if ((e->targetname && !Q_stricmp(e->targetname, who)) || (e->NPC_targetname && !Q_stricmp(e->NPC_targetname, who))
				|| (e->script_targetname && !Q_stricmp(e->script_targetname, who)))
				return e;
		}
		return nullptr;
	}

	void Rodrigues(const float r[3], float m[3][3])
	{
		const float a = std::sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2]);
		if (a < 1e-7f)
		{
			for (int y = 0; y < 3; y++)
				for (int x = 0; x < 3; x++) m[y][x] = x == y ? 1.0f : 0.0f;
			return;
		}
		const float k[3] = { r[0] / a, r[1] / a, r[2] / a };
		const float s = std::sin(a), c = std::cos(a), v = 1 - c;
		m[0][0] = c + k[0] * k[0] * v; m[0][1] = k[0] * k[1] * v - k[2] * s; m[0][2] = k[0] * k[2] * v + k[1] * s;
		m[1][0] = k[1] * k[0] * v + k[2] * s; m[1][1] = c + k[1] * k[1] * v; m[1][2] = k[1] * k[2] * v - k[0] * s;
		m[2][0] = k[2] * k[0] * v - k[1] * s; m[2][1] = k[2] * k[1] * v + k[0] * s; m[2][2] = c + k[2] * k[2] * v;
	}
}

namespace
{
	float Rand01(unsigned& s)
	{
		s ^= s << 13; s ^= s >> 17; s ^= s << 5;
		return (s & 0xffffff) / 16777216.0f;
	}
	float RandRange(unsigned& s, const float* r) { return r[0] + (r[1] - r[0]) * Rand01(s); }

	// A saccade takes about 25 ms + 2.4 ms per degree (Lee, Badler & Badler, Eyes Alive). Our ease is
	// exponential and 95 % there after three time constants.
	float SaccadeTau(const float degrees) { return (0.025f + 0.0024f * std::fabs(degrees)) / 3.0f; }

	// Direction of a small eye move: right, left, up and down are about twice as common as the four
	// diagonals (same source). out = pitch (down positive), yaw (left positive), unit length.
	void SaccadeDir(unsigned& rng, float out[2])
	{
		static const float weight[8] = { 15.54f, 6.46f, 17.69f, 7.44f, 16.80f, 7.89f, 20.38f, 7.79f };	// right, then every 45 degrees over up
		float r = Rand01(rng) * 99.99f;
		int k = 0;
		while (k < 7 && r >= weight[k]) r -= weight[k++];
		const float a = k * 0.78539816f;
		out[0] = -std::sin(a);
		out[1] = -std::cos(a);
	}

	// Each eye turns in by atan(half the eye distance / distance): 1.1 units is about 3.15 cm.
	float VergenceAngle(const float dist) { return dist > 1.0f ? (std::min)(6.0f, 57.29578f * std::atan(1.1f / dist)) : 0.0f; }

	// ext_data/faces/profiles.txt:
	//   profile <name>            (name = model folder, e.g. dooku_bf2, or "default")
	//   mood <pose|neutral> <relative frequency>
	//   moodStrength <0..1>   moodHold <min s> <max s>
	//   blink <min s> <max s>   blinkLen <min ms> <max ms>   doubleBlink <chance>   halfBlink <chance>
	//   saccade <min s> <max s> <degrees>   glance <chance> <degrees>   vergence <scale>
	//   micro <amount>   combat <pose> <max weight> [rise/s fall/s]   talkEmphasis <amount>
	//   headDrift <pitch> <yaw> <roll>   breath <degrees> <hz>   nod <degrees>   headTalk <x>
	//   headFollow <share>   pauseBlink <chance>   headShift <yaw> <pitch> <roll>   shiftGap <min s> <max s>
	//   headLead <s>   mouthAsym <weight>   shiftHz <hz>   speechJitter <degrees>
	//   visDynamics <jaw hz> <contact hz> <lip hz> <lip damping>
	//   end
	void LoadProfiles()
	{
		if (g_profilesLoaded) return;
		g_profilesLoaded = true;
		g_profiles["default"].moods = { { "neutral", 4 }, { "thoughtful", 1 }, { "lid_soft", 1 } };
		char* buf = nullptr;
		if (gi.FS_ReadFile("ext_data/faces/profiles.txt", reinterpret_cast<void**>(&buf)) <= 0 || !buf) return;
		FaceProfile* pr = nullptr;
		bool clearedMoods = false;
		const char* p = buf;
		while (*p)
		{
			const std::string w = NextToken(p);
			if (w.empty() || w[0] == '#' || w.rfind("//", 0) == 0) { NextLine(p); continue; }
			auto f = [&]() { return static_cast<float>(atof(NextToken(p))); };
			if (w == "profile") { pr = &g_profiles[NextToken(p)]; clearedMoods = false; }
			else if (w == "end") pr = nullptr;
			else if (pr)
			{
				if (w == "mood")
				{
					if (!clearedMoods) { pr->moods.clear(); clearedMoods = true; }
					std::string pose = NextToken(p);
					pr->moods.emplace_back(pose, f());
				}
				else if (w == "moodStrength") pr->moodStrength = f();
				else if (w == "moodHold") { pr->moodHold[0] = f(); pr->moodHold[1] = f(); }
				else if (w == "blink") { pr->blinkGap[0] = f(); pr->blinkGap[1] = f(); }
				else if (w == "blinkLen") { pr->blinkLen[0] = f(); pr->blinkLen[1] = f(); }
				else if (w == "doubleBlink") pr->doubleBlink = f();
				else if (w == "halfBlink") pr->halfBlink = f();
				else if (w == "saccade") { pr->saccadeGap[0] = f(); pr->saccadeGap[1] = f(); pr->saccadeSize = f(); }
				else if (w == "glance") { pr->glance = f(); pr->glanceSize = f(); }
				else if (w == "vergence") pr->vergence = f();
				else if (w == "micro") pr->micro = f();
				else if (w == "combat")
				{
					pr->combatPose = NextToken(p); pr->combatMax = f();
					const char* t = NextToken(p);
					if (t[0]) { pr->combatRise = static_cast<float>(atof(t)); pr->combatFall = f(); }
				}
				else if (w == "talkEmphasis") pr->talkEmphasis = f();
				else if (w == "headDrift") { pr->headDrift[0] = f(); pr->headDrift[1] = f(); pr->headDrift[2] = f(); }
				else if (w == "breath") { pr->breath = f(); pr->breathRate = f(); }
				else if (w == "nod") pr->nod = f();
				else if (w == "headTalk") pr->headTalk = f();
				else if (w == "headFollow") pr->headFollow = f();
				else if (w == "pauseBlink") pr->pauseBlink = f();
				else if (w == "headShift") { pr->headShift[0] = f(); pr->headShift[1] = f(); pr->headShift[2] = f(); }
				else if (w == "shiftGap") { pr->shiftGap[0] = f(); pr->shiftGap[1] = f(); }
				else if (w == "headLead") pr->headLead = f();
				else if (w == "mouthAsym") pr->mouthAsym = f();
				else if (w == "shiftHz") pr->shiftHz = f();
				else if (w == "speechJitter") pr->speechJitter = f();
				else if (w == "visDynamics") { for (float& v : pr->visDyn) v = f(); }
			}
			NextLine(p);
		}
		gi.FS_FreeFile(buf);
		Com_Printf("face: %d profiles\n", static_cast<int>(g_profiles.size()));
	}

	const FaceProfile& ProfileFor(const FaceState& st)
	{
		LoadProfiles();
		auto it = g_profiles.find(st.profileName.empty() ? st.model : st.profileName);
		if (it == g_profiles.end()) it = g_profiles.find("default");
		return it->second;
	}

	// a held change of head attitude: turn back across the centre more often than further out,
	// so the head wanders around neutral
	void NewHeadShift(FaceState& st, const FaceProfile& pr, const int now)
	{
		float side = st.shift[1] > 0 ? -1.0f : 1.0f;
		if (Rand01(st.rng) < 0.3f) side = -side;
		st.shift[0] = pr.headShift[1] * (Rand01(st.rng) * 2 - 1);
		st.shift[1] = side * pr.headShift[0] * (0.35f + 0.65f * Rand01(st.rng));
		st.shift[2] = pr.headShift[2] * (Rand01(st.rng) * 2 - 1);
		st.nextShift = now + static_cast<int>(RandRange(st.rng, pr.shiftGap) * 1000.0f);
		st.asymGoal = Rand01(st.rng);	// a new attitude also changes how one corner of the mouth pulls
	}

	bool InCombat(const gentity_t* g)
	{
		if (!g->client) return false;
		const playerState_t& ps = g->client->ps;
		if (ps.weaponTime > 0 || ps.saberMove > 1 || ps.saberBlocked) return true;
		if (g->painDebounceTime > level.time - 1500) return true;
		if (g->enemy && g->enemy->health > 0 && g->enemy->client)
		{
			vec3_t d;
			VectorSubtract(g->enemy->currentOrigin, g->currentOrigin, d);
			if (VectorLengthSquared(d) < 300.0f * 300.0f) return true;
		}
		return false;
	}

	// lip bones ride the lip spring of visDynamics; everything else in a mouth shape rides the jaw spring
	bool LipBone(const std::string& n)
	{
		std::string l(n);
		for (char& c : l) c = static_cast<char>(tolower(static_cast<unsigned char>(c)));
		return l.find("lip") != std::string::npos || l.compare(0, 6, "corner") == 0;
	}

	bool MouthBone(const std::string& n)
	{
		static const char* const keys[] = { "Lip", "Jaw", "Chin", "Tongue", "Mouth", "Teeth" };
		for (const char* k : keys)
			if (n.find(k) != std::string::npos) return true;
		return false;
	}
}

// eye offset from the idle behaviour, added in CG_G2EyeAngles (degrees: pitch, yaw)
void CG_FaceEyeOffset(const int entityNum, float out[2])
{
	out[0] = out[1] = 0;
	if (entityNum < 0 || entityNum >= MAX_GENTITIES) return;
	const FaceState& st = g_face[entityNum];
	if (st.eyeForce) { out[0] = st.eyeForceAng[0]; out[1] = st.eyeForceAng[1]; return; }	// studio eye posing
	if (!st.lifeInit || st.idleOff) return;
	// CG_G2EyeAngles aims at a .dir look-at itself (CG_FaceLookPoint) and eases back when it ends, so the
	// look-at's share stays out, also while it fades. With it the eyes would swing out once more at "k off".
	out[0] = st.eyeOff[0] + st.gg[0] - st.gLook[0];
	out[1] = st.eyeOff[1] + st.gg[1] - st.gLook[1];
}

// The point a running .dir look-at ("k" cue) aims at. False when none runs.
bool CG_FaceLookPoint(const int entityNum, vec3_t out)
{
	if (entityNum < 0 || entityNum >= MAX_GENTITIES) return false;
	const FaceState& st = g_face[entityNum];
	if (st.lookEnt < 0 || st.lookEnt >= MAX_GENTITIES || st.idleOff || st.eyeForce) return false;
	const gentity_t* e = &g_entities[st.lookEnt];
	if (!e->inuse) return false;
	VectorCopy(e->client ? e->client->renderInfo.eyePoint : e->currentOrigin, out);
	return true;
}

// How far each eye turns in for a target at this distance (degrees), scaled by the profile.
float CG_FaceVergence(const int entityNum, const float dist)
{
	if (entityNum < 0 || entityNum >= MAX_GENTITIES || g_face[entityNum].eyeForce) return 0.0f;
	return VergenceAngle(dist) * ProfileFor(g_face[entityNum]).vergence;
}

// head offset from the head life layer, added to the head and neck look angles in
// CG_G2PlayerAngles (degrees: pitch, yaw, roll). One frame behind CG_FaceUpdate.
void CG_FaceHeadOffset(const int entityNum, float out[3])
{
	out[0] = out[1] = out[2] = 0;
	if (entityNum < 0 || entityNum >= MAX_GENTITIES) return;
	const FaceState& st = g_face[entityNum];
	if (!st.lifeInit || st.idleOff || st.eyeForce || ProfileFor(st).visDyn[0] <= 0) return;
	for (int i = 0; i < 3; i++) out[i] = st.head[i] + st.beat[i] + st.sp[i] * st.heldK + st.jit[i] + st.dd[i];
}

// called for every sound registration so voice lines can be matched to their lipsync file
void CG_FaceRememberSound(const int handle, const char* name)
{
	if (handle > 0 && name) g_soundNames[handle] = name;
}

// a voice sound starts on an entity
void CG_FaceOnVoice(const int entityNum, const int sfx)
{
	if (entityNum < 0 || entityNum >= MAX_GENTITIES) return;
	const auto it = g_soundNames.find(sfx);
	if (it == g_soundNames.end())
	{
		if (cg_developer.integer) Com_Printf("face: voice sfx %d on %d has no name\n", sfx, entityNum);
		return;
	}
	FaceState& st = g_face[entityNum];
	int len = 0;
	const bool have = LoadLip(it->second, st.lip, len, &st.cues);
	st.nextCue = 0;
	LoadDir(it->second, st.dcues);
	st.nextD = 0;
	if (cg_developer.integer) Com_Printf("face: voice %s on %d, lipsync %s\n", it->second.c_str(), entityNum, have ? "yes" : "no (volume)");
	if (have)
	{
		st.lipStart = cg.time;
		st.lipEnd = cg.time + len + 100;
	}
	else
	{
		st.lip.clear();
		st.lipEnd = 0;
	}
}

// Face9 Direct: run the .dir track of the playing line and ease the layer, head and gaze toward it
static void FaceDirect(const centity_t* cent, FaceState& st, const int now, const float dt)
{
	const int t = now - st.lipStart;
	while (st.nextD < st.dcues.size() && st.dcues[st.nextD].ms <= t && now < st.lipEnd + 4000)
	{
		const FaceState::DCue& c = st.dcues[st.nextD++];
		const auto num = [&](const size_t i, const float d) { return i < c.a.size() ? static_cast<float>(atof(c.a[i].c_str())) : d; };
		const float ms = c.a.empty() ? 300.0f : (std::max)(1.0f, num(c.a.size() - 1, 300.0f));
		if (c.kind == 'b')
		{
			// a blink with a big eye move, as people do
			if (now - st.lastBlinkAt > 250) st.nextBlink = now;
		}
		else if (c.kind == 'l' && !c.a.empty())
		{
			if (c.a[0] == "none") st.layerTarget = 0;
			else
			{
				if (c.a[0] != st.layer)
				{
					if (st.layerW > st.layerPrevW) { st.layerPrev = st.layer; st.layerPrevW = st.layerW; }
					st.layerW = 0;
				}
				st.layer = c.a[0];
				st.layerTarget = num(1, 0.6f);
			}
			st.layerRate = 1000.0f / ms;
		}
		else if (c.kind == 'h')
		{
			for (int i = 0; i < 3; i++) st.dGoal[i] = st.hBase[i] = num(i, 0);
			st.dW = 3.9f / (ms * 0.001f);	// critically damped: ~90 % there after ms, eased both ends
		}
		else if (c.kind == 'g' && !c.a.empty())
		{
			if (c.a[0] == "off") st.gazeOn = false;
			else { st.gazeOn = true; st.gGoal[0] = num(0, 0); st.gGoal[1] = num(1, 0); }
			st.gTau = ms / 3000.0f;
		}
		else if (c.kind == 'k' && !c.a.empty())
		{
			if (c.a[0] == "off") { st.lookEnt = -1; st.gazeOn = false; st.gTau = SaccadeTau((std::max)(std::fabs(st.gg[0]), std::fabs(st.gg[1]))); for (int i = 0; i < 3; i++) st.dGoal[i] = st.hBase[i]; }
			else
			{
				const gentity_t* e = FindWho(c.a[0].c_str());
				st.lookEnt = e ? e->s.number : -1;
				st.lookHeadMs = c.a.size() > 1 ? ms : 600.0f;
				st.dW = 3.9f / (st.lookHeadMs * 0.001f);
				st.gTau = SaccadeTau(0);	// set from the size of the jump below
				if (!e && cg_developer.integer) Com_Printf("face: look target %s not found\n", c.a[0].c_str());
			}
		}
	}
	// after the line the direction relaxes back to neutral (slowly, eased) unless a look is still running
	if (st.lipEnd && now > st.lipEnd + 1200 && st.nextD >= st.dcues.size() && !st.dcues.empty())
	{
		st.dcues.clear();
		st.nextD = 0;
		if (st.lookEnt >= 0) st.gTau = 0.06f;
		st.lookEnt = -1;
		st.gazeOn = false;
		st.layerTarget = 0;
		st.layerRate = 1000.0f / 900.0f;
		for (int i = 0; i < 3; i++) st.dGoal[i] = st.hBase[i] = 0;
		st.dW = 3.9f / 1.1f;
	}
	// look-at: the head takes ~65 % of the turn (eased). The eyes jump to the target at once, as far as
	// they reach, and turn back while the head catches up, so the gaze stays on the target.
	if (st.lookEnt >= 0 && cent->gent && cent->gent->client)
	{
		const gentity_t* e = &g_entities[st.lookEnt];
		if (!e->inuse) st.lookEnt = -1;
		else
		{
			vec3_t to, ang;
			VectorSubtract(e->client ? e->client->renderInfo.eyePoint : e->currentOrigin, cent->gent->client->renderInfo.eyePoint, to);
			vectoangles(to, ang);
			const float yaw = Com_Clamp(-70.0f, 70.0f, AngleNormalize180(ang[YAW] - cent->lerpAngles[YAW]));
			const float pitch = Com_Clamp(-35.0f, 35.0f, AngleNormalize180(ang[PITCH]));
			// on top of the directed attitude (a raised or lowered head keeps it while it turns)
			st.dGoal[0] = st.hBase[0] + pitch * 0.6f; st.dGoal[1] = st.hBase[1] + yaw * 0.65f; st.dGoal[2] = st.hBase[2] - yaw * 0.05f;
			// eye = target - head, with the head as it is posed now (eyeAngles, as in CG_G2EyeAngles)
			const vec3_t& face = cent->gent->client->renderInfo.eyeAngles;
			st.gazeOn = true;
			st.gGoal[0] = Com_Clamp(-18.0f, 18.0f, AngleNormalize180(ang[PITCH] - face[PITCH]));
			st.gGoal[1] = Com_Clamp(-22.0f, 22.0f, AngleNormalize180(ang[YAW] - face[YAW]));
			// a new target is a saccade whose speed follows its size; once there, the eyes hold on tightly
			const float miss = (std::max)(std::fabs(st.gGoal[0] - st.gg[0]), std::fabs(st.gGoal[1] - st.gg[1]));
			if (miss > 6.0f) st.gTau = (std::max)(st.gTau, SaccadeTau(miss));
			else if (miss < 1.5f) st.gTau = SaccadeTau(0);
		}
	}
	const float lr = st.layerRate * dt;
	st.layerW = st.layerW < st.layerTarget ? (std::min)(st.layerTarget, st.layerW + lr) : (std::max)(st.layerTarget, st.layerW - lr);
	st.layerPrevW = (std::max)(0.0f, st.layerPrevW - lr);
	st.exprPrevW = (std::max)(0.0f, st.exprPrevW - st.exprRate * dt);
	const float span = dt > 0.1f ? 0.1f : dt;
	const int steps = static_cast<int>(std::ceil(span / 0.008f));
	const float h = steps > 0 ? span / steps : 0.0f;
	for (int s = 0; s < steps; s++)
		for (int i = 0; i < 3; i++)
		{
			st.dv[i] += (st.dW * st.dW * (st.dGoal[i] - st.dd[i]) - 2.0f * st.dW * st.dv[i]) * h;
			st.dd[i] += st.dv[i] * h;
		}
	const float kg = 1.0f - std::exp(-dt / (std::max)(0.008f, st.gTau));
	for (int i = 0; i < 2; i++)
	{
		st.gg[i] += ((st.gazeOn ? st.gGoal[i] : 0.0f) - st.gg[i]) * kg;
		st.gLook[i] += ((st.gazeOn && st.lookEnt >= 0 ? st.gGoal[i] : 0.0f) - st.gLook[i]) * kg;
	}
	// a directed head keeps its life (drift, beats) but the wandering attitude shifts shrink
	const bool held = st.lookEnt >= 0 || std::fabs(st.dGoal[0]) > 0.5f || std::fabs(st.dGoal[1]) > 0.5f || std::fabs(st.dGoal[2]) > 0.5f;
	st.heldK += ((held ? 0.35f : 1.0f) - st.heldK) * (1.0f - std::exp(-dt / 0.4f));
}

// true while the face runtime animates this character's head (Raven's talking head bob stays off then)
bool CG_FaceDrivesHead(const int entityNum)
{
	if (entityNum < 0 || entityNum >= MAX_GENTITIES) return false;
	const FaceState& st = g_face[entityNum];
	return st.lifeInit && !st.idleOff && !st.eyeForce && ProfileFor(st).visDyn[0] > 0;
}

// every frame, after the head and eye angles, for each Ghoul2 character
void CG_FaceUpdate(const centity_t* cent)
{
	gentity_t* gent = cent->gent;
	if (!gent || !gent->client || gent->playerModel < 0 || gent->ghoul2.size() <= gent->playerModel) return;
	CGhoul2Info& g2 = gent->ghoul2[gent->playerModel];
	FaceState& st = g_face[gent->s.number];
	// re-check the model whenever the character's model file changes (playermodel, NPC spawn reuse)
	if (st.glm != g2.mFileName)
	{
		st.glm = g2.mFileName;
		st.model = ModelFolder(g2);
        for (auto& side : st.alar) for (float& value : side) value = 0;
		st.boneIndex.clear();
	}
	const FaceDef& def = LoadDef(st.model);
	if (!def.valid) return;
	if (st.boneIndex.size() != def.bones.size())
	{
		st.boneIndex.resize(def.bones.size());
		for (size_t i = 0; i < def.bones.size(); i++)
			st.boneIndex[i] = gi.G2API_GetBoneIndex(&g2, def.bones[i].name.c_str(), qtrue);
	}

	const int now = cg.time;
	float dt = (now - st.lastTime) * 0.001f;
	if (dt < 0 || dt > 0.25f) dt = 0.016f;
	st.lastTime = now;

	// --- mouth: lipsync file, else voice volume, else rest
	float target[NUM_VISEMES] = { 0 };
	if (!st.lip.empty() && now < st.lipEnd)
	{
		const int t = now - st.lipStart;
		size_t k = 0;
		while (k + 1 < st.lip.size() && st.lip[k + 1].ms <= t) k++;
		target[st.lip[k].shape] = 1.0f;
	}
	else
	{
		const int vol = gi.VoiceVolume[gent->s.number];
		if (vol > 0)
		{
			// rough: louder opens wider; vary shape a little so it doesn't look mechanical
			const float v = vol > 10 ? 1.0f : vol / 10.0f;
			const int pick = (now / 90 + gent->s.number) % 3;
			target[pick == 0 ? 2 : pick == 1 ? 3 : 1] = 0.35f + 0.65f * v;
			target[8] = 1.0f - target[pick == 0 ? 2 : pick == 1 ? 3 : 1];
		}
		else
		{
			target[8] = 1.0f;
		}
	}
	const FaceProfile& pr = ProfileFor(st);
	const bool weighted = pr.visDyn[0] > 0 && pr.visDyn[1] > 0;
	if (weighted)
	{
		// critically damped jaw spring; lips on their own slightly under-damped spring so they settle
		const bool contact = target[0] > 0.5f || target[6] > 0.5f || target[8] > 0.5f || st.vis[0] + st.vis[6] > 0.45f;
		const float w = 6.2831853f * (contact ? pr.visDyn[1] : pr.visDyn[0]);
		const float lipHz = pr.visDyn[2] > 0 ? pr.visDyn[2] : pr.visDyn[0];
		const float wl = 6.2831853f * lipHz * (contact ? pr.visDyn[1] / pr.visDyn[0] : 1.0f);
		const float zl = pr.visDyn[3] > 0 ? pr.visDyn[3] : 1.0f;
		const int n = static_cast<int>(std::ceil(dt / 0.004f));
		const float h = dt / (n > 0 ? n : 1);
		for (int s = 0; s < n; s++)
			for (int i = 0; i < NUM_VISEMES; i++)
			{
				st.visV[i] += (w * w * (target[i] - st.vis[i]) - 2.0f * w * st.visV[i]) * h;
				st.vis[i] += st.visV[i] * h;
				st.visLV[i] += (wl * wl * (target[i] - st.visL[i]) - 2.0f * zl * wl * st.visLV[i]) * h;
				st.visL[i] += st.visLV[i] * h;
			}
	}
	else
	{
		const float kv = 1.0f - std::exp(-dt / 0.045f);
		for (int i = 0; i < NUM_VISEMES; i++)
		{
			st.vis[i] += (target[i] - st.vis[i]) * kv;
			st.visL[i] = st.vis[i];
			st.visV[i] = st.visLV[i] = 0;
		}
	}

	// --- expression
	if (st.exprUntil && now > st.exprUntil)
	{
		st.exprTarget = 0;
		st.exprUntil = 0;
	}
	const float step = st.exprRate * dt;
	if (st.exprW < st.exprTarget) st.exprW = st.exprW + step > st.exprTarget ? st.exprTarget : st.exprW + step;
	else if (st.exprW > st.exprTarget) st.exprW = st.exprW - step < st.exprTarget ? st.exprTarget : st.exprW - step;

	// --- face life: blinks, gaze, moods, micro motion, combat tension, talk emphasis
	if (!st.lifeInit)
	{
		st.lifeInit = true;
		st.rng = 0x9E3779B9u ^ (gent->s.number * 2654435761u) ^ static_cast<unsigned>(now);
		if (!st.rng) st.rng = 1;
		// staggered start so actors don't blink or change expression together
		st.nextBlink = now + static_cast<int>(Rand01(st.rng) * pr.blinkGap[1] * 1000.0f);
		st.moodUntil = now + static_cast<int>(Rand01(st.rng) * pr.moodHold[1] * 1000.0f);
		st.nextSaccade = now + static_cast<int>(Rand01(st.rng) * 1500.0f);
		for (float& ph : st.phase) ph = Rand01(st.rng) * 100.0f;
		for (float& ph : st.hphase) ph = Rand01(st.rng) * 100.0f;
	}
	const bool speaking = (!st.lip.empty() && now < st.lipEnd) || gi.VoiceVolume[gent->s.number] > 0;
	const bool life = !st.idleOff && gent->health > 0;
	// a manual expression (faceexpr / cue) overrides the idle moods
	const float idleScale = life ? 1.0f - (st.exprW > 1 ? 1 : st.exprW) : 0.0f;

	// combat tension builds while fighting and fades afterwards
	if (life && InCombat(gent)) st.tension += pr.combatRise * dt;
	else st.tension -= pr.combatFall * dt;
	st.tension = st.tension < 0 ? 0 : (st.tension > 1 ? 1 : st.tension);

	// blinks: irregular, sometimes double or half; fewer while focused in a fight
	if (now >= st.nextBlink)
	{
		st.blinkStart = now;
		st.lastBlinkAt = now;
		st.blinkLen = (std::max)(60, static_cast<int>(RandRange(st.rng, pr.blinkLen)));
		st.blinkDepth = Rand01(st.rng) < pr.halfBlink ? 0.55f + 0.2f * Rand01(st.rng) : 1.0f;
		float gap = RandRange(st.rng, pr.blinkGap) * (1.0f + st.tension * 0.8f);
		if (Rand01(st.rng) < 0.15f) gap *= 0.4f;					// clusters
		st.nextBlink = now + static_cast<int>(gap * 1000.0f);
		st.secondBlink = Rand01(st.rng) < pr.doubleBlink ? now + st.blinkLen + 70 + static_cast<int>(Rand01(st.rng) * 80) : 0;
	}
	if (st.secondBlink && now >= st.secondBlink)
	{
		st.blinkStart = now;
		st.blinkDepth = 1.0f;
		st.secondBlink = 0;
	}
	float blink = 0;
	{
		// fast close, slower open
		const float b = (now - st.blinkStart) / static_cast<float>(st.blinkLen);
		if (b >= 0 && b < 1)
		{
			// eased blink: the lid speeds up and lands shut, then opens quickly and slows at the end
			const float u = b < 0.35f ? b / 0.35f : (b - 0.35f) / 0.65f;
			blink = st.blinkDepth * (b < 0.35f ? u * u * (3.0f - 2.0f * u) : (1.0f - u) * (1.0f - u));
		}
	}
	if (gent->health <= 0) blink = 1.0f;

	// gaze: small idle saccades and brief glances; tiny ones only when looking at someone on purpose
	if (now >= st.nextSaccade)
	{
		const bool deliberate = gent->client->renderInfo.lookTarget >= 0 && gent->client->renderInfo.lookTarget < ENTITYNUM_WORLD;
		float size = pr.saccadeSize * (deliberate ? 0.35f : 1.0f) * (1.0f - st.tension * 0.6f);
		const bool glance = !deliberate && st.tension < 0.3f && Rand01(st.rng) < pr.glance;
		if (glance)
		{
			size = pr.glanceSize;
			st.glanceUntil = now + 400 + static_cast<int>(Rand01(st.rng) * 900);
		}
		// step from where the eyes are, along one of eight directions. Pitch range is half the yaw range.
		// A step that would leave the range goes the other way. A glance starts from straight ahead.
		float dir[2];
		SaccadeDir(st.rng, dir);
		const float reach = size * (glance ? 0.4f + 0.6f * Rand01(st.rng) : 0.4f + 0.8f * Rand01(st.rng));
		const float range[2] = { size * 0.5f, size };
		for (int i = 0; i < 2; i++)
		{
			const float from = glance ? 0.0f : Com_Clamp(-range[i], range[i], st.eyeGoal[i]);
			const float move = dir[i] * reach * (i == 0 ? 0.5f : 1.0f);
			st.eyeGoal[i] = Com_Clamp(-range[i], range[i], std::fabs(from + move) > range[i] ? from - move : from + move);
		}
		st.eyeTau = SaccadeTau((std::max)(std::fabs(st.eyeGoal[0] - st.eyeOff[0]), std::fabs(st.eyeGoal[1] - st.eyeOff[1])));
		st.nextSaccade = now + static_cast<int>(RandRange(st.rng, pr.saccadeGap) * 1000.0f);
		if (glance) st.nextSaccade = st.glanceUntil;
		if (glance && Rand01(st.rng) < 0.5f && !st.secondBlink) st.nextBlink = now + 60;	// people often blink on a big eye move
	}
	else if (st.glanceUntil && now >= st.glanceUntil)
	{
		st.glanceUntil = 0;
		st.eyeGoal[0] *= 0.15f;
		st.eyeGoal[1] *= 0.15f;
		st.eyeTau = SaccadeTau((std::max)(std::fabs(st.eyeGoal[0] - st.eyeOff[0]), std::fabs(st.eyeGoal[1] - st.eyeOff[1])));
	}
	if (life)
	{
		// small jumps land in one frame, big glances take two or three
		const float ke = 1.0f - std::exp(-dt / st.eyeTau);
		for (int i = 0; i < 2; i++) st.eyeOff[i] += (st.eyeGoal[i] * (st.gazeOn ? 0.25f : 1.0f) - st.eyeOff[i]) * ke;
	}

	// moods: drift between the profile's expressions, crossfading slowly
	if (life && now >= st.moodUntil && !pr.moods.empty())
	{
		float total = 0;
		for (const auto& m : pr.moods) total += m.second;
		float r = Rand01(st.rng) * total;
		std::string pick = pr.moods.back().first;
		for (const auto& m : pr.moods)
		{
			if (r < m.second) { pick = m.first; break; }
			r -= m.second;
		}
		if (pick == "neutral") pick.clear();
		if (pick != st.mood)
		{
			st.moodPrev = st.mood;
			st.moodPrevW = st.moodW;
			st.mood = pick;
			st.moodW = 0;
		}
		st.moodTarget = pr.moodStrength * (0.6f + 0.4f * Rand01(st.rng));
		st.moodUntil = now + static_cast<int>(RandRange(st.rng, pr.moodHold) * 1000.0f);
	}
	{
		const float km = 1.0f - std::exp(-dt / 1.2f);				// ~1 s crossfade
		st.moodW += (st.moodTarget - st.moodW) * km;
		st.moodPrevW += (0.0f - st.moodPrevW) * km;
	}

	// talking: brows lift on stressed syllables (a wide-open mouth after a closed one, or a volume jump)
	if (speaking && life)
	{
		int vis = 8;
		for (int i = 0; i < NUM_VISEMES; i++) if (target[i] > 0.5f) vis = i;
		const int vol = gi.VoiceVolume[gent->s.number];
		const bool jump = vol - st.lastVol > 4;
		const bool stress = ((vis == 3 || vis == 2) && (st.lastViseme == 0 || st.lastViseme == 8 || st.lastViseme == 1))
			|| jump;
		if (stress && Rand01(st.rng) < 0.6f) st.emphasis = 0.6f + 0.4f * Rand01(st.rng);
		// head gestures lead the voice: read the stress headLead seconds ahead in the lip track
		int ahead = vis;
		const bool track = !st.lip.empty() && now < st.lipEnd;
		if (track)
		{
			const int ta = now - st.lipStart + static_cast<int>(pr.headLead * 1000.0f);
			size_t k = 0;
			while (k + 1 < st.lip.size() && st.lip[k + 1].ms <= ta) k++;
			ahead = st.lip[k].shape;
		}
		const bool headStress = track
			? (((ahead == 3 || ahead == 2) && (st.aheadViseme == 0 || st.aheadViseme == 8 || st.aheadViseme == 1)) || jump)
			: stress;
		st.aheadViseme = ahead;
		if (headStress && Rand01(st.rng) < 0.6f)
		{
			const float strength = 0.6f + 0.4f * Rand01(st.rng);
			if (pr.headShift[0] > 0 && now >= st.nextShift) NewHeadShift(st, pr, now);
			if (pr.nod > 0 && now >= st.beatUntil)
			{
				// a small nod, with a little turn and tilt so beats don't all look alike
				st.beatGoal[0] = pr.nod * (0.55f + 0.45f * strength);
				st.beatGoal[1] = pr.nod * 0.35f * (Rand01(st.rng) * 2 - 1);
				st.beatGoal[2] = pr.nod * 0.25f * (Rand01(st.rng) * 2 - 1);
				st.beatUntil = now + 90 + static_cast<int>(Rand01(st.rng) * 60);
			}
		}
		st.lastViseme = vis;
		st.lastVol = vol;
	}
	st.emphasis *= std::exp(-dt / 0.35f);

	// --- head life: the head is never quite still. Layers, all in degrees:
	//   drift   two incommensurate sines per axis, larger while talking, smaller in a fight
	//   breath  a slow pitch cycle
	//   follow  the head turns part of the way toward a big eye move, after the eyes
	//   beats   a quick nod on stressed syllables and a settle at the end of a line
	if (life)
	{
		const float tt = now * 0.001f;
		const float talk = speaking ? pr.headTalk : 1.0f;
		const float calmHead = 1.0f - 0.5f * st.tension;
		static const float fa[3] = { 0.071f, 0.053f, 0.061f }, fb[3] = { 0.19f, 0.137f, 0.163f };
		float goal[3];
		for (int i = 0; i < 3; i++)
		{
			const float n = 0.62f * std::sin(6.2831853f * fa[i] * tt + st.hphase[i])
				+ 0.38f * std::sin(6.2831853f * fb[i] * tt + st.hphase[i + 3]);
			goal[i] = pr.headDrift[i] * n * talk * calmHead;
		}
		goal[0] += pr.breath * std::sin(6.2831853f * pr.breathRate * tt + st.hphase[6]);
		// syllable-rate head motion whose size follows how open the mouth will be headLead ahead
		// (filmed speakers' heads move faster when they speak louder, slightly before the sound)
		{
			static const float jawOpen[NUM_VISEMES] = { 0.0f, 0.0698f, 0.2446f, 0.5348f, 0.3199f, 0.1144f, 0.0167f, 0.2027f, 0.0f };
			float e;
			if (!st.lip.empty() && now < st.lipEnd)
			{
				const int ta = now - st.lipStart + static_cast<int>(pr.headLead * 1000.0f);
				size_t k = 0;
				while (k + 1 < st.lip.size() && st.lip[k + 1].ms <= ta) k++;
				e = jawOpen[st.lip[k].shape] / 0.3f;
			}
			else e = gi.VoiceVolume[gent->s.number] / 8.0f;
			if (e > 1) e = 1;
			st.talkE += (e - st.talkE) * (1.0f - std::exp(-dt / 0.12f));
			static const float fr[3][3] = { { 1.7f, 2.3f, 3.1f }, { 1.9f, 2.6f, 3.4f }, { 1.5f, 2.1f, 2.9f } };
			static const float axis[3] = { 1.0f, 1.3f, 0.7f };
			for (int i = 0; i < 3; i++)
				st.jit[i] = pr.speechJitter * st.talkE * axis[i] *
					(0.5f * std::sin(6.2831853f * fr[i][0] * tt + st.hphase[i] * 1.3f)
						+ 0.3f * std::sin(6.2831853f * fr[i][1] * tt + st.hphase[i + 3] * 1.7f)
						+ 0.2f * std::sin(6.2831853f * fr[i][2] * tt + st.hphase[7] + i));
		}
		goal[0] += pr.headFollow * st.eyeGoal[0];
		goal[1] += pr.headFollow * st.eyeGoal[1];
		// talking lifts the chin a little
		st.talkLift += ((speaking ? -0.7f : 0.0f) - st.talkLift) * (1.0f - std::exp(-dt / 0.6f));
		goal[0] += st.talkLift;
		// speech beats
		if (speaking && !st.wasSpeaking)
		{
			st.speakSince = now;
			if (pr.headShift[0] > 0 && now - st.lastQuiet > 300) NewHeadShift(st, pr, now);
		}
		if (!speaking)
		{
			st.lastQuiet = now;
			if (now - st.speakSince > 1500)
				for (float& v : st.shift) v *= std::exp(-dt / 2.0f);
		}
		st.asym += (st.asymGoal - st.asym) * (1.0f - std::exp(-dt / 0.5f));
		if (!speaking && st.wasSpeaking && now - st.speakSince > 800 && pr.nod > 0)
		{
			st.beatGoal[0] = pr.nod * 0.6f;		// settle down at the end of a line
			st.beatGoal[1] = st.beatGoal[2] = 0;
			st.beatUntil = now + 260;
		}
		st.wasSpeaking = speaking;
		if (st.beatUntil && now >= st.beatUntil)
		{
			st.beatGoal[0] = st.beatGoal[1] = st.beatGoal[2] = 0;
			st.beatUntil = 0;
		}
		// critically damped springs: slow for the drift layer, quick for beats
		const float w1 = 6.2831853f * 1.1f, w2 = 6.2831853f * 3.0f, w3 = 6.2831853f * pr.shiftHz;
		// small substeps: one 50 ms Euler step (a 20 fps hitch) let the 3 Hz spring overshoot and a
		// faster shiftHz blow up; 8 ms steps stay stable at any frame rate
		const float span = dt > 0.1f ? 0.1f : dt;
		const int steps = static_cast<int>(std::ceil(span / 0.008f));
		const float h = steps > 0 ? span / steps : 0.0f;
		for (int s = 0; s < steps; s++)
			for (int i = 0; i < 3; i++)
			{
				// held head shifts on their own spring
				st.sv[i] += (w3 * w3 * (st.shift[i] - st.sp[i]) - 2.0f * w3 * st.sv[i]) * h;
				st.sp[i] += st.sv[i] * h;
				st.headVel[i] += (w1 * w1 * (goal[i] - st.head[i]) - 2.0f * w1 * st.headVel[i]) * h;
				st.head[i] += st.headVel[i] * h;
				st.beatVel[i] += (w2 * w2 * (st.beatGoal[i] - st.beat[i]) - 2.0f * w2 * st.beatVel[i]) * h;
				st.beat[i] += st.beatVel[i] * h;
			}
	}
	else
	{
		for (int i = 0; i < 3; i++) st.head[i] = st.headVel[i] = st.beat[i] = st.beatVel[i] = st.sp[i] = st.sv[i] = st.jit[i] = 0;
	}

	// a short pause inside a line is a natural moment to blink
	if (life && !st.lip.empty() && now < st.lipEnd)
	{
		if (target[8] > 0.5f)
		{
			if (!st.quietSince) { st.quietSince = now; st.pauseBlinked = false; }
			if (!st.pauseBlinked && now - st.quietSince >= 150)
			{
				st.pauseBlinked = true;
				if (now - st.lastBlinkAt > 900 && Rand01(st.rng) < pr.pauseBlink) st.nextBlink = now;
			}
		}
		else st.quietSince = 0;
	}

	// expression cues from the line's .lip file drive the manual expression
	if (!st.cues.empty() && now < st.lipEnd)
	{
		const int t = now - st.lipStart;
		while (st.nextCue < st.cues.size() && st.cues[st.nextCue].ms <= t)
		{
			const FaceState::Cue& c = st.cues[st.nextCue++];
			st.exprRate = 1000.0f / (c.blend > 1 ? c.blend : 1);
			if (c.pose == "none") { st.exprTarget = 0; }
			else
			{
				if (st.expr != c.pose)
				{
					// cross-fade: the old expression fades out while the new one comes in
					if (st.exprW > st.exprPrevW) { st.exprPrev = st.expr; st.exprPrevW = st.exprW; }
					st.exprW = 0;
				}
				st.expr = c.pose;
				st.exprTarget = c.w;
			}
			st.exprUntil = st.lipEnd + 600;		// relax after the line
		}
	}
	FaceDirect(cent, st, now, dt);

	// --- blend poses into per-bone local rotation / translation
	const size_t nb = def.bones.size();
	std::vector<float> acc(nb * 6, 0.0f);
	auto add = [&](const char* name, const float w)
		{
			if (w <= 0.001f) return;
			const auto it = def.poses.find(name);
			if (it == def.poses.end()) return;
			for (const FacePoseKey& k : it->second)
				for (int j = 0; j < 3; j++)
				{
					acc[k.bone * 6 + j] += w * k.r[j];
					acc[k.bone * 6 + 3 + j] += w * k.t[j];
				}
		};
	if (weighted)
	{
		// jaw-spring weight for jaw, teeth, tongue and cheeks, lip-spring weight for the lip bones
		for (int i = 0; i < NUM_VISEMES; i++)
		{
			const auto it = def.poses.find(k_visemes[i]);
			if (it == def.poses.end()) continue;
			const float wj = st.vis[i] < 0 ? 0.0f : (st.vis[i] > 1 ? 1.0f : st.vis[i]);
			const float wl = st.visL[i] < 0 ? 0.0f : (st.visL[i] > 1 ? 1.0f : st.visL[i]);
			if (wj <= 0.001f && wl <= 0.001f) continue;
			for (const FacePoseKey& k : it->second)
			{
				const float w = LipBone(def.bones[k.bone].name) ? wl : wj;
				for (int j = 0; j < 3; j++)
				{
					acc[k.bone * 6 + j] += w * k.r[j];
					acc[k.bone * 6 + 3 + j] += w * k.t[j];
				}
			}
		}
	}
	else
		for (int i = 0; i < NUM_VISEMES; i++) add(k_visemes[i], st.vis[i]);
	if (!st.expr.empty()) add(st.expr.c_str(), st.exprW);
	if (!st.exprPrev.empty()) add(st.exprPrev.c_str(), st.exprPrevW);
	if (!st.layer.empty()) add(st.layer.c_str(), st.layerW);
	if (!st.layerPrev.empty()) add(st.layerPrev.c_str(), st.layerPrevW);
	add("blink", blink);
	// rigs whose eyes are face bones (no eyeball_l / eyeball_r) look with look_* poses, 10 degrees each
	if (life && def.poses.count("look_left"))
	{
		const float ep = Com_Clamp(-18.0f, 18.0f, st.eyeOff[0] + st.gg[0]), ey = Com_Clamp(-22.0f, 22.0f, st.eyeOff[1] + st.gg[1]);
		// both eyes meet on a near target: the left eye turns a little right, the right eye a little left
		{
			int at = st.lookEnt;
			if (at < 0 && gent->client->renderInfo.lookTarget >= 0 && gent->client->renderInfo.lookTarget < ENTITYNUM_WORLD)
				at = gent->client->renderInfo.lookTarget;
			if (at < 0 && gent->enemy && gent->enemy->client && gent->enemy->health > 0) at = gent->enemy->s.number;
			float want = 0;
			if (at >= 0 && at < MAX_GENTITIES && at != gent->s.number && g_entities[at].inuse && !st.eyeForce)
			{
				const gentity_t* e = &g_entities[at];
				vec3_t d;
				VectorSubtract(e->client ? e->client->renderInfo.eyePoint : e->currentOrigin, gent->client->renderInfo.eyePoint, d);
				want = VergenceAngle(VectorLength(d)) * pr.vergence;
			}
			st.verg += (want - st.verg) * (1.0f - std::exp(-dt / 0.1f));
		}
		// like add(), but gaze_l and gaze_r get their own share
		auto addSide = [&](const char* name, const float w0, const float wl, const float wr)
			{
				const auto it = def.poses.find(name);
				if (it == def.poses.end()) return;
				for (const FacePoseKey& k : it->second)
				{
					const std::string& n = def.bones[k.bone].name;
					const float w = n == "gaze_l" ? wl : n == "gaze_r" ? wr : w0;
					for (int j = 0; j < 3; j++)
					{
						acc[k.bone * 6 + j] += w * k.r[j];
						acc[k.bone * 6 + 3 + j] += w * k.t[j];
					}
				}
			};
		const float el = ey - st.verg, er = ey + st.verg;
		addSide("look_left", ey > 0 ? ey / 10.0f : 0.0f, el > 0 ? el / 10.0f : 0.0f, er > 0 ? er / 10.0f : 0.0f);
		addSide("look_right", ey < 0 ? -ey / 10.0f : 0.0f, el < 0 ? -el / 10.0f : 0.0f, er < 0 ? -er / 10.0f : 0.0f);
		add("look_down", ep > 0 ? ep / 10.0f : 0.0f);
		add("look_up", ep < 0 ? -ep / 10.0f : 0.0f);
	}

	// idle layer: lipsync owns the mouth while talking
	auto addIdle = [&](const char* name, const float w)
		{
			if (w <= 0.001f || !name[0]) return;
			const auto it = def.poses.find(name);
			if (it == def.poses.end()) return;
			for (const FacePoseKey& k : it->second)
			{
				const float m = speaking && MouthBone(def.bones[k.bone].name) ? 0.15f : 1.0f;
				for (int j = 0; j < 3; j++)
				{
					acc[k.bone * 6 + j] += w * m * k.r[j];
					acc[k.bone * 6 + 3 + j] += w * m * k.t[j];
				}
			}
		};
	if (idleScale > 0)
	{
		const float calm = 1.0f - st.tension;
		addIdle(st.mood.c_str(), st.moodW * idleScale * calm);
		addIdle(st.moodPrev.c_str(), st.moodPrevW * idleScale * calm);
		addIdle(pr.combatPose.c_str(), st.tension * pr.combatMax * idleScale);
		// micro motion: slow, incommensurate drift so the face is never frozen
		const float tt = now * 0.001f;
		const float n1 = 0.5f + 0.5f * std::sin(tt * 0.37f + st.phase[0]) * std::sin(tt * 0.91f + st.phase[1]);
		const float n2 = 0.5f + 0.5f * std::sin(tt * 0.53f + st.phase[2]) * std::sin(tt * 1.27f + st.phase[3]);
		addIdle("brow_up", (n1 * pr.micro + st.emphasis * pr.talkEmphasis) * idleScale);
		addIdle("brow_in", n2 * pr.micro * 0.7f * idleScale);
		addIdle("lid_soft", (1.0f - n1) * pr.micro * idleScale);
	}
	// mouth asymmetry rides with the head attitude; small and corner-only, so it stays half on under expressions
	if (life && pr.mouthAsym > 0)
	{
		const float side = pr.mouthAsym * (1.0f - 0.5f * (st.exprW > 1 ? 1 : st.exprW));
		add("side_l", st.asym > 0.5f ? (st.asym - 0.5f) * 2.0f * side : 0.0f);
		add("side_r", st.asym < 0.5f ? (0.5f - st.asym) * 2.0f * side : 0.0f);
	}

	// Optional alar controls. Allow a quick lift, then a slower return.
    if (life && def.poses.count("nasal_breath"))
    {
        const float phase = 6.2831853f * pr.breathRate * now * .001f + st.hphase[6];
        const float inhale = .5f + .5f * std::sin(phase);
        add("nasal_breath", inhale * inhale * (.34f + .66f * st.vis[8]));
    }

    for (size_t i = 0; i < nb; i++)
	{
		if (st.boneIndex[i] < 0) continue;
		const FaceBone& b = def.bones[i];
        if (b.name == "alar_l" || b.name == "alar_r")
        {
            float* prev = st.alar[b.name == "alar_l" ? 0 : 1];
            for (int k = 0; k < 3; ++k)
            {
                float& v = acc[i*6+3+k];
                const float tau = std::fabs(v) > std::fabs(prev[k]) ? .047f : .102f;
                prev[k] += (v - prev[k]) * (1.0f - std::exp(-dt / tau));
                v = prev[k];
            }
        }
        float L[3][4];
		float R[3][3];
		Rodrigues(&acc[i * 6], R);
		for (int y = 0; y < 3; y++)
		{
			for (int x = 0; x < 3; x++) L[y][x] = R[y][x];
			L[y][3] = acc[i * 6 + 3 + y];
		}
		// the override is applied after the bone's own animation: base * local * base^-1
		float tmp[3][4];
		mdxaBone_t m;
		Mul34(L, b.inv, tmp);
		Mul34(b.base, tmp, m.matrix);
		gi.G2API_SetBoneAnglesMatrixIndex(&g2, st.boneIndex[i], m, BONE_ANGLES_POSTMULT, nullptr, 0, now);
	}
}

// --- commands
void CG_FaceExpr_f()
{
	if (cgi_Argc() < 3)
	{
		Com_Printf("usage: faceexpr <who> <pose|none> [weight] [seconds] [blend ms]\n");
		return;
	}
	gentity_t* e = FindWho(CG_Argv(1));
	if (!e)
	{
		Com_Printf("faceexpr: nobody called %s\n", CG_Argv(1));
		return;
	}
	FaceState& st = g_face[e->s.number];
	const std::string pose = CG_Argv(2); // CG_Argv reuses its buffer on each call.
	const float w = cgi_Argc() > 3 ? static_cast<float>(atof(CG_Argv(3))) : 1.0f;
	const float sec = cgi_Argc() > 4 ? static_cast<float>(atof(CG_Argv(4))) : 0.0f;
	const float blend = cgi_Argc() > 5 ? static_cast<float>(atof(CG_Argv(5))) : 250.0f;
	st.exprRate = 1000.0f / (blend > 1 ? blend : 1);
	if (!Q_stricmp(pose.c_str(), "none"))
	{
		st.exprTarget = 0;
		st.exprUntil = 0;
		return;
	}
	if (st.expr != pose) st.exprW = 0;
	st.expr = pose;
	st.exprTarget = w;
	st.exprUntil = sec > 0 ? cg.time + static_cast<int>(sec * 1000) : 0;
}

void CG_FaceLip_f()
{
	if (cgi_Argc() < 3)
	{
		Com_Printf("usage: facelip <who> <sound path>\n");
		return;
	}
	gentity_t* e = FindWho(CG_Argv(1));
	if (!e)
	{
		Com_Printf("facelip: nobody called %s\n", CG_Argv(1));
		return;
	}
	const sfxHandle_t h = cgi_S_RegisterSound(CG_Argv(2));
	cgi_S_StartSound(nullptr, e->s.number, CHAN_VOICE, h);
}

void CG_FaceLook_f()
{
	if (cgi_Argc() < 3)
	{
		Com_Printf("usage: facelook <who> <who2|off>\n");
		return;
	}
	gentity_t* e = FindWho(CG_Argv(1));
	if (!e || !e->client)
	{
		Com_Printf("facelook: nobody called %s\n", CG_Argv(1));
		return;
	}
	if (!Q_stricmp(CG_Argv(2), "off"))
	{
		e->client->renderInfo.lookTarget = ENTITYNUM_NONE;
		return;
	}
	const gentity_t* t = FindWho(CG_Argv(2));
	if (t) e->client->renderInfo.lookTarget = t->s.number;
}

void CG_FaceInfo_f()
{
	gentity_t* e = FindWho(cgi_Argc() > 1 ? CG_Argv(1) : "player");
	if (!e || !e->client || e->playerModel < 0 || e->ghoul2.size() <= e->playerModel)
	{
		Com_Printf("faceinfo: no Ghoul2 character\n");
		return;
	}
	CGhoul2Info& g2 = e->ghoul2[e->playerModel];
	const std::string model = ModelFolder(g2);
	const FaceDef& def = LoadDef(model);
	const FaceState& st = g_face[e->s.number];
	int found = 0;
	for (const int b : st.boneIndex) found += b >= 0;
	Com_Printf("faceinfo: entity %d, glm %s, model '%s', face file %s (%d bones, %d poses), bones found %d/%d\n",
		e->s.number, g2.mFileName, model.c_str(), def.valid ? "loaded" : "MISSING",
		static_cast<int>(def.bones.size()), static_cast<int>(def.poses.size()), found, static_cast<int>(st.boneIndex.size()));
	Com_Printf("  expression '%s' %.2f -> %.2f, lipsync %s, voice volume %d, update ran %d ms ago\n", st.expr.c_str(),
		st.exprW, st.exprTarget, !st.lip.empty() && cg.time < st.lipEnd ? "playing" : "none",
		gi.VoiceVolume[e->s.number], cg.time - st.lastTime);
}

// cineaudio play <file> [who]  - play any sound as someone's voice line, with lipsync
//   <file>: full path ("sound/chars/dooku/misc/taunt1.mp3") or a bare name, looked up in sound/cine/
//   [who]: player (default), entity number, or targetname / NPC_targetname / script_targetname
// cineaudio stop [who]          - stop that person's lipsync (the sound itself finishes)
void CG_CineAudio_f()
{
	if (cgi_Argc() < 2 || (Q_stricmp(CG_Argv(1), "play") && Q_stricmp(CG_Argv(1), "stop")))
	{
		Com_Printf("usage: cineaudio play <file> [who]   |   cineaudio stop [who]\n");
		return;
	}
	const bool play = !Q_stricmp(CG_Argv(1), "play");
	const char* whoName = cgi_Argc() > (play ? 3 : 2) ? CG_Argv(play ? 3 : 2) : "player";
	gentity_t* e = FindWho(whoName);
	if (!e)
	{
		Com_Printf("cineaudio: nobody called %s\n", whoName);
		return;
	}
	if (!play)
	{
		g_face[e->s.number].lip.clear();
		g_face[e->s.number].lipEnd = 0;
		return;
	}
	if (cgi_Argc() < 3)
	{
		Com_Printf("usage: cineaudio play <file> [who]\n");
		return;
	}
	std::string path = CG_Argv(2);
	if (path.find('/') == std::string::npos) path = "sound/cine/" + path;
	const sfxHandle_t h = cgi_S_RegisterSound(path.c_str());
	if (!h)
	{
		Com_Printf("cineaudio: can't load %s\n", path.c_str());
		return;
	}
	cgi_S_StartSound(nullptr, e->s.number, CHAN_VOICE_GLOBAL, h);
}

// faceidle <who> on|off|<profile>   idle behaviour (blinks, gaze, moods) per character
void CG_FaceIdle_f()
{
	if (cgi_Argc() < 3)
	{
		Com_Printf("usage: faceidle <who> on|off|<profile>\n");
		return;
	}
	const gentity_t* e = FindWho(CG_Argv(1));
	if (!e)
	{
		Com_Printf("faceidle: nobody called %s\n", CG_Argv(1));
		return;
	}
	FaceState& st = g_face[e->s.number];
	const char* a = CG_Argv(2);
	if (!Q_stricmp(a, "off")) st.idleOff = true;
	else if (!Q_stricmp(a, "on")) st.idleOff = false;
	else
	{
		LoadProfiles();
		st.profileName = a;
		st.idleOff = false;
		st.moodUntil = 0;
		if (!g_profiles.count(a)) Com_Printf("faceidle: no profile '%s' (using default)\n", a);
	}
}


// ---------------------------------------------------------------------------------------------
// Cinematic Studio (Phase 8): face tracks drive these
// ---------------------------------------------------------------------------------------------

namespace
{
	CGhoul2Info* FaceModel(const int ent)
	{
		if (ent < 0 || ent >= MAX_GENTITIES) return nullptr;
		gentity_t* e = &g_entities[ent];
		if (!e->inuse || !e->client || e->playerModel < 0 || e->ghoul2.size() <= e->playerModel) return nullptr;
		return &e->ghoul2[e->playerModel];
	}
}

bool CS_FaceHasRig(const int ent)
{
	CGhoul2Info* g2 = FaceModel(ent);
	return g2 && LoadDef(ModelFolder(*g2)).valid;
}

// the expression poses of the model (not the one-letter mouth shapes)
void CS_FacePoses(const int ent, std::vector<std::string>& out)
{
	out.clear();
	CGhoul2Info* g2 = FaceModel(ent);
	if (!g2) return;
	const FaceDef& def = LoadDef(ModelFolder(*g2));
	for (auto& p : def.poses)
		if (p.first.size() > 1) out.push_back(p.first);
	std::sort(out.begin(), out.end());
}

void CS_FaceExpr(const int ent, const char* pose, const float weight, const int blendMs)
{
	if (ent < 0 || ent >= MAX_GENTITIES) return;
	FaceState& st = g_face[ent];
	st.exprRate = 1000.0f / static_cast<float>(blendMs > 1 ? blendMs : 1);
	if (!pose || !pose[0]) { st.exprTarget = 0; st.exprUntil = 0; return; }
	if (st.expr != pose) st.exprW = 0;
	st.expr = pose;
	st.exprTarget = weight;
	st.exprUntil = 0;
}

void CS_FaceIdle(const int ent, const bool on, const char* profile)
{
	if (ent < 0 || ent >= MAX_GENTITIES) return;
	FaceState& st = g_face[ent];
	st.idleOff = !on;
	const std::string pr = profile ? profile : "";
	if (on && st.profileName != pr) { st.profileName = pr; st.moodUntil = 0; }
}

void CS_FaceEyes(const int ent, const bool force, const float pitch, const float yaw)
{
	if (ent < 0 || ent >= MAX_GENTITIES) return;
	FaceState& st = g_face[ent];
	st.eyeForce = force;
	st.eyeForceAng[0] = pitch;
	st.eyeForceAng[1] = yaw;
}
