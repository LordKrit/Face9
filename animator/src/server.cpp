// Face9 Animator: a small local program behind the page. Reads the game's files the way the game does, runs the speech models, saves the lines.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
#else
#include <dlfcn.h>
#include <unistd.h>
#endif
#include "httplib.h"
#include "miniz.h"
#include "c-api.h"
#include <pocketsphinx.h>
#define MINIMP3_IMPLEMENTATION
#include "minimp3.h"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <map>
#include <memory>
#include <mutex>
#include <random>
#include <set>
#include <string>
#include <thread>
#include <vector>
namespace fs = std::filesystem;
using std::string;
using httplib::Request;
using httplib::Response;

static fs::path U(const string& s) { return fs::path(std::u8string(s.begin(), s.end())); }
static string S(const fs::path& p) { const auto u = p.generic_u8string(); return string(u.begin(), u.end()); }
static string Lower(string s) { for (char& c : s) { if (c >= 'A' && c <= 'Z') c += 32; if (c == '\\') c = '/'; } return s; }
static string J(const string& s)
{
	string o = "\"";
	for (const unsigned char c : s)
	{
		if (c == '"' || c == '\\') { o += '\\'; o += static_cast<char>(c); }
		else if (c < 32 || c == 127) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
		else o += static_cast<char>(c);
	}
	return o + "\"";
}
static bool Utf8(const string& s) // names in old packs can be anything
{
	for (size_t i = 0; i < s.size();)
	{
		const unsigned char c = s[i];
		const int n = c < 0x80 ? 0 : c >> 5 == 6 ? 1 : c >> 4 == 14 ? 2 : c >> 3 == 30 ? 3 : -1;
		if (n < 0 || i + n >= s.size() + (n == 0)) return false;
		for (int k = 1; k <= n; k++) if ((static_cast<unsigned char>(s[i + k]) >> 6) != 2) return false;
		i += n + 1;
	}
	return true;
}
static fs::path s_home; // the folder of the program
static bool ReadAll(const fs::path& p, string& out)
{
	std::ifstream f(p, std::ios::binary);
	if (!f) return false;
	out.assign(std::istreambuf_iterator<char>(f), {});
	return true;
}
static bool WriteAll(const fs::path& p, const string& data)
{
	std::error_code ec;
	fs::create_directories(p.parent_path(), ec);
	std::ofstream f(p, std::ios::binary | std::ios::trunc);
	f.write(data.data(), static_cast<std::streamsize>(data.size()));
	f.close();
	return !f.fail();
}
static void Log(const string& s)
{
	static std::mutex m;
	std::lock_guard<std::mutex> l(m);
	std::ofstream f(s_home / "log.txt", std::ios::app);
	f << s << "\n";
}

// ---- the game's files: base, then MD; in a folder the loose files first, then the pk3s by name, the later one wins --------------------
#ifdef _WIN32
#define Seek _fseeki64
#define Tell _ftelli64
#else
#define Seek fseeko
#define Tell ftello
#endif
struct Pack
{
	string name;
	fs::path path;
	FILE* file = nullptr;
	std::mutex lock;
	~Pack() { if (file) fclose(file); }
};
struct Entry { int pack = -1; uint64_t at = 0; uint64_t packed = 0; int method = 0; uint64_t size = 0; string real; fs::path loose; };
static uint64_t LE(const unsigned char* const p, const int n) { uint64_t v = 0; for (int i = n - 1; i >= 0; i--) v = v << 8 | p[i]; return v; }
// The list of a zip. Forgiving: one strange entry doesn't cost the whole pack, as in the game
static bool ZipList(FILE* const f, std::vector<Entry>& out)
{
	Seek(f, 0, SEEK_END);
	const uint64_t size = static_cast<uint64_t>(Tell(f));
	const size_t tail = static_cast<size_t>(std::min<uint64_t>(size, 65536 + 64));
	std::vector<unsigned char> b(tail);
	Seek(f, static_cast<long long>(size - tail), SEEK_SET);
	if (tail < 22 || fread(b.data(), 1, tail, f) != tail) return false;
	size_t e = tail - 22;
	while (LE(&b[e], 4) != 0x06054b50) if (!e--) return false;
	uint64_t count = LE(&b[e + 10], 2), length = LE(&b[e + 12], 4), at = LE(&b[e + 16], 4);
	if (e >= 20 && LE(&b[e - 20], 4) == 0x07064b50) // zip64
	{
		unsigned char h[56];
		Seek(f, static_cast<long long>(LE(&b[e - 12], 8)), SEEK_SET);
		if (fread(h, 1, 56, f) == 56 && LE(h, 4) == 0x06064b50) { count = LE(h + 32, 8); length = LE(h + 40, 8); at = LE(h + 48, 8); }
	}
	if (length > size || at > size - length || length > (1ull << 30)) return false;
	std::vector<unsigned char> d(static_cast<size_t>(length));
	Seek(f, static_cast<long long>(at), SEEK_SET);
	if (fread(d.data(), 1, d.size(), f) != d.size()) return false;
	size_t p = 0;
	for (uint64_t i = 0; i < count && p + 46 <= d.size() && LE(&d[p], 4) == 0x02014b50; i++)
	{
		const size_t n = LE(&d[p + 28], 2), x = LE(&d[p + 30], 2), c = LE(&d[p + 32], 2);
		if (p + 46 + n + x > d.size()) break;
		Entry t;
		t.method = static_cast<int>(LE(&d[p + 10], 2));
		t.packed = LE(&d[p + 20], 4);
		t.size = LE(&d[p + 24], 4);
		t.at = LE(&d[p + 42], 4);
		t.real.assign(reinterpret_cast<const char*>(&d[p + 46]), n);
		for (size_t q = p + 46 + n, end = q + x; q + 4 <= end;)
		{
			const size_t id = LE(&d[q], 2), len = LE(&d[q + 2], 2);
			size_t r = q + 4;
			const size_t stop = std::min(end, r + len);
			if (id == 1) for (uint64_t* const v : { &t.size, &t.packed, &t.at }) if (*v == 0xffffffffull && r + 8 <= stop) { *v = LE(&d[r], 8); r += 8; }
			q += 4 + len;
		}
		if (!t.real.empty() && t.real.back() != '/' && t.at < size && !(LE(&d[p + 8], 2) & 1)) out.push_back(std::move(t));
		p += 46 + n + x + c;
	}
	return true;
}
static bool ZipRead(FILE* const f, const Entry& e, const uint64_t want, string& out)
{
	unsigned char h[30];
	if (Seek(f, static_cast<long long>(e.at), SEEK_SET) || fread(h, 1, 30, f) != 30 || LE(h, 4) != 0x04034b50) return false;
	Seek(f, static_cast<long long>(e.at + 30 + LE(h + 26, 2) + LE(h + 28, 2)), SEEK_SET);
	out.resize(static_cast<size_t>(want));
	if (!want) return true;
	if (e.method == 0) return fread(out.data(), 1, out.size(), f) == out.size();
	if (e.method != 8) return false;
	mz_stream z{};
	if (mz_inflateInit2(&z, -MZ_DEFAULT_WINDOW_BITS) != MZ_OK) return false;
	std::vector<unsigned char> in(1 << 17);
	uint64_t left = e.packed;
	size_t done = 0;
	int r = MZ_OK;
	while (done < out.size() && r == MZ_OK)
	{
		if (!z.avail_in)
		{
			const size_t n = fread(in.data(), 1, static_cast<size_t>(std::min<uint64_t>(in.size(), left)), f);
			if (!n) break;
			left -= n;
			z.next_in = in.data();
			z.avail_in = static_cast<unsigned>(n);
		}
		const unsigned room = static_cast<unsigned>(std::min<size_t>(out.size() - done, 1u << 30));
		z.next_out = reinterpret_cast<unsigned char*>(out.data()) + done;
		z.avail_out = room;
		r = mz_inflate(&z, MZ_SYNC_FLUSH);
		done += room - z.avail_out;
		if (r == MZ_BUF_ERROR && !z.avail_in && left) r = MZ_OK;
	}
	mz_inflateEnd(&z);
	return done == out.size();
}
struct Game
{
	fs::path data; // GameData
	string mod = "MD";
	std::vector<std::unique_ptr<Pack>> packs;
	std::map<string, Entry> files;
};
static std::shared_ptr<Game> s_game;
static std::mutex s_gameLock;
static std::shared_ptr<Game> TheGame() { std::lock_guard<std::mutex> l(s_gameLock); return s_game; }

static int PathCmp(const string& a, const string& b)
{
	for (size_t i = 0;; i++)
	{
		int c = i < a.size() ? static_cast<unsigned char>(a[i]) : 0, d = i < b.size() ? static_cast<unsigned char>(b[i]) : 0;
		if (c >= 'a' && c <= 'z') c -= 32;
		if (d >= 'a' && d <= 'z') d -= 32;
		if (c == '\\' || c == ':') c = '/';
		if (d == '\\' || d == ':') d = '/';
		if (c != d) return c < d ? -1 : 1;
		if (!c) return 0;
	}
}
static bool Wanted(const string& n)
{
	static const char* const roots[] = { "models/", "ext_data/", "shaders/", "sound/", "gfx/", "textures/", "strings/", "ui/" };
	for (const char* r : roots) if (n.rfind(r, 0) == 0) return true;
	return false;
}
static void AddFolder(Game& g, const fs::path& dir)
{
	std::error_code ec;
	for (const char* root : { "models/players", "ext_data", "shaders", "sound", "models/map_objects", "gfx" })
	{
		const fs::path at = dir / root;
		if (!fs::is_directory(at, ec)) continue;
		for (fs::recursive_directory_iterator it(at, fs::directory_options::skip_permission_denied, ec), end; it != end; it.increment(ec))
		{
			if (ec) break;
			if (!it->is_regular_file(ec)) continue;
			const string rel = S(fs::relative(it->path(), dir, ec));
			Entry e;
			e.size = it->file_size(ec);
			e.real = rel;
			e.loose = it->path();
			g.files[Lower(rel)] = e;
		}
	}
	std::vector<fs::path> paks;
	for (fs::directory_iterator it(dir, ec), end; it != end; it.increment(ec))
	{
		if (ec) break;
		if (Lower(S(it->path().extension())) == ".pk3") paks.push_back(it->path());
	}
	std::sort(paks.begin(), paks.end(), [](const fs::path& a, const fs::path& b) { return PathCmp(S(a.filename()), S(b.filename())) < 0; });
	for (const fs::path& p : paks)
	{
		auto pack = std::make_unique<Pack>();
		pack->name = S(dir.filename()) + "/" + S(p.filename());
		pack->path = p;
#ifdef _WIN32
		pack->file = _wfopen(p.c_str(), L"rb");
#else
		pack->file = fopen(p.c_str(), "rb");
#endif
		if (!pack->file) { Log("can't open " + pack->name); continue; }
		std::vector<Entry> list;
		if (!ZipList(pack->file, list)) { Log("no zip: " + pack->name); continue; }
		const int num = static_cast<int>(g.packs.size());
		for (Entry& e : list)
		{
			const string low = Lower(e.real);
			if (!Wanted(low) || !Utf8(low)) continue;
			e.pack = num;
			g.files[low] = std::move(e);
		}
		g.packs.push_back(std::move(pack));
	}
}
static bool OpenGame(const fs::path& data, const string& mod)
{
	std::error_code ec;
	if (!fs::is_directory(data / "base", ec)) return false;
	const auto g = std::make_shared<Game>();
	g->data = data;
	g->mod = mod;
	const auto t = std::chrono::steady_clock::now();
	AddFolder(*g, data / "base");
	if (!mod.empty() && Lower(mod) != "base") AddFolder(*g, data / U(mod));
	Log(std::to_string(g->files.size()) + " files of " + std::to_string(g->packs.size()) + " packs, "
		+ std::to_string(std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t).count()) + " ms");
	std::lock_guard<std::mutex> l(s_gameLock);
	s_game = g;
	return true;
}
static bool ReadGame(const Game& g, const string& name, string& out, uint64_t max = 0)
{
	const auto it = g.files.find(Lower(name));
	if (it == g.files.end()) return false;
	const Entry& e = it->second;
	const uint64_t want = max ? std::min(max, e.size) : e.size;
	if (e.pack < 0)
	{
		std::ifstream f(e.loose, std::ios::binary);
		if (!f) return false;
		out.resize(want);
		f.read(out.data(), static_cast<std::streamsize>(want));
		out.resize(static_cast<size_t>(f.gcount()));
		return true;
	}
	Pack& p = *g.packs[static_cast<size_t>(e.pack)];
	std::lock_guard<std::mutex> l(p.lock);
	return ZipRead(p.file, e, want, out);
}

// ---- settings ---------------------------------------------------------------------------------------------------------
static string Setting(const string& text, const string& key) // "key=value" lines
{
	size_t at = 0;
	while (at < text.size())
	{
		size_t end = text.find('\n', at);
		if (end == string::npos) end = text.size();
		string line = text.substr(at, end - at);
		while (!line.empty() && line.back() == '\r') line.pop_back();
		if (line.rfind(key + "=", 0) == 0) return line.substr(key.size() + 1);
		at = end + 1;
	}
	return "";
}
static fs::path FindGame()
{
	std::error_code ec;
	std::vector<string> tries;
#ifdef _WIN32
	for (char d = 'C'; d <= 'Z'; d++)
	{
		if (GetDriveTypeA((string(1, d) + ":\\").c_str()) != DRIVE_FIXED) continue;
		for (const char* p : { ":/Steam", ":/SteamLibrary", ":/Program Files (x86)/Steam", ":/Program Files/Steam", ":/Games/Steam", ":/Games/SteamLibrary" })
			tries.push_back(string(1, d) + p + "/steamapps/common/Jedi Academy/GameData");
		for (const char* p : { ":/GOG Games/Star Wars Jedi Knight - Jedi Academy/GameData", ":/Program Files (x86)/LucasArts/Star Wars Jedi Knight Jedi Academy/GameData" })
			tries.push_back(string(1, d) + p);
	}
#endif
	for (const string& t : tries) if (fs::is_directory(U(t) / "MD", ec)) return U(t);
	for (const string& t : tries) if (fs::is_directory(U(t) / "base", ec)) return U(t);
	return {};
}

// ---- speech -----------------------------------------------------------------------------------------------------------
struct Ears
{
	decltype(&SherpaOnnxCreateOfflineRecognizer) create = nullptr;
	decltype(&SherpaOnnxCreateOfflineStream) stream = nullptr;
	decltype(&SherpaOnnxAcceptWaveformOffline) accept = nullptr;
	decltype(&SherpaOnnxDecodeOfflineStream) decode = nullptr;
	decltype(&SherpaOnnxGetOfflineStreamResult) result = nullptr;
	decltype(&SherpaOnnxDestroyOfflineRecognizerResult) freeResult = nullptr;
	decltype(&SherpaOnnxDestroyOfflineStream) freeStream = nullptr;
	const SherpaOnnxOfflineRecognizer* rec = nullptr;
	// who is speaking
	decltype(&SherpaOnnxCreateSpeakerEmbeddingExtractor) voiceCreate = nullptr;
	decltype(&SherpaOnnxSpeakerEmbeddingExtractorDim) voiceDim = nullptr;
	decltype(&SherpaOnnxSpeakerEmbeddingExtractorCreateStream) voiceStream = nullptr;
	decltype(&SherpaOnnxOnlineStreamAcceptWaveform) voiceAccept = nullptr;
	decltype(&SherpaOnnxOnlineStreamInputFinished) voiceEnd = nullptr;
	decltype(&SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding) voiceRun = nullptr;
	decltype(&SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding) voiceFree = nullptr;
	decltype(&SherpaOnnxDestroyOnlineStream) voiceStreamFree = nullptr;
	const SherpaOnnxSpeakerEmbeddingExtractor* voice = nullptr;
	bool voiceTried = false;
	std::mutex lock;
	string error;
	bool tried = false;
};
static Ears s_ears;
static string ModelPath(const fs::path& p) // the speech library opens files by an 8 bit name: a short one if need be
{
#ifdef _WIN32
	string s = S(p);
	if (std::any_of(s.begin(), s.end(), [](const char c) { return static_cast<unsigned char>(c) > 127; }))
	{
		wchar_t b[1024];
		const DWORD n = GetShortPathNameW(p.c_str(), b, 1024);
		if (n && n < 1024) return S(fs::path(b));
	}
	return s;
#else
	return S(p);
#endif
}
static bool JoinModel() // big files come in pieces: <name>.001, .002 ... and <name>.size
{
	static std::mutex once;
	std::lock_guard<std::mutex> l(once);
	std::error_code ec;
	const fs::path dir = s_home / "models";
	std::vector<fs::path> names;
	for (fs::directory_iterator it(dir, ec), end; it != end; it.increment(ec))
	{
		if (ec) break;
		if (it->path().extension() == ".001") names.push_back(dir / it->path().stem());
	}
	for (const fs::path& whole : names)
	{
		const auto part = [&](const int i) { char n[8]; snprintf(n, sizeof n, ".%03d", i); fs::path p = whole; p += n; return p; };
		fs::path tmp = whole, size = whole;
		tmp += ".tmp";
		size += ".size";
		{
			std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
			for (int i = 1; i < 1000 && fs::exists(part(i), ec); i++)
			{
				std::ifstream in(part(i), std::ios::binary);
				out << in.rdbuf();
			}
			if (!out) { Log("no room to put the speech model together"); return false; }
		}
		string want;
		if (ReadAll(size, want) && fs::file_size(tmp, ec) != strtoull(want.c_str(), nullptr, 10))
		{
			Log(S(whole.filename()) + " is not complete");
			fs::remove(tmp, ec);
			if (S(whole.filename()).rfind("encoder", 0) != 0) continue; // (the words can be heard without it)
			return false;
		}
		fs::remove(whole, ec);
		fs::rename(tmp, whole, ec);
		if (ec) return false;
		for (int i = 1; i < 1000 && fs::exists(part(i), ec); i++) fs::remove(part(i), ec);
	}
	return fs::exists(dir / "encoder.int8.weights", ec) && fs::exists(dir / "encoder.int8.onnx", ec);
}
static bool StartEars() // (with the lock)
{
	Ears& e = s_ears;
	if (e.tried) return e.rec != nullptr;
	e.tried = true;
#ifdef _WIN32
	SetDllDirectoryW((s_home / "bin").c_str());
	const HMODULE lib = LoadLibraryW((s_home / "bin" / "sherpa-onnx-c-api.dll").c_str());
	const auto get = [&](const char* n) { return lib ? reinterpret_cast<void*>(GetProcAddress(lib, n)) : nullptr; };
	if (!lib) e.error = "bin/sherpa-onnx-c-api.dll can't be loaded (error " + std::to_string(GetLastError()) + ")";
#else
	void* const lib = dlopen((s_home / "bin" / "libsherpa-onnx-c-api.so").c_str(), RTLD_NOW);
	const auto get = [&](const char* n) { return lib ? dlsym(lib, n) : nullptr; };
	if (!lib) e.error = dlerror();
#endif
	if (!lib) { Log(e.error); return false; }
#define GET(to, name) e.to = reinterpret_cast<decltype(e.to)>(get(#name))
	GET(create, SherpaOnnxCreateOfflineRecognizer);
	GET(stream, SherpaOnnxCreateOfflineStream);
	GET(accept, SherpaOnnxAcceptWaveformOffline);
	GET(decode, SherpaOnnxDecodeOfflineStream);
	GET(result, SherpaOnnxGetOfflineStreamResult);
	GET(freeResult, SherpaOnnxDestroyOfflineRecognizerResult);
	GET(freeStream, SherpaOnnxDestroyOfflineStream);
	GET(voiceCreate, SherpaOnnxCreateSpeakerEmbeddingExtractor);
	GET(voiceDim, SherpaOnnxSpeakerEmbeddingExtractorDim);
	GET(voiceStream, SherpaOnnxSpeakerEmbeddingExtractorCreateStream);
	GET(voiceAccept, SherpaOnnxOnlineStreamAcceptWaveform);
	GET(voiceEnd, SherpaOnnxOnlineStreamInputFinished);
	GET(voiceRun, SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding);
	GET(voiceFree, SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding);
	GET(voiceStreamFree, SherpaOnnxDestroyOnlineStream);
	if (!e.create || !e.stream || !e.accept || !e.decode || !e.result) { e.error = "the speech library is another version"; return false; }
	if (!JoinModel()) { e.error = "The speech model in the models folder is missing or not complete."; return false; }
	const fs::path dir = s_home / "models";
	const string encoder = ModelPath(dir / "encoder.int8.onnx"), decoder = ModelPath(dir / "decoder.int8.onnx"), joiner = ModelPath(dir / "joiner.int8.onnx"), tokens = ModelPath(dir / "tokens.txt");
	SherpaOnnxOfflineRecognizerConfig c;
	memset(&c, 0, sizeof c);
	c.feat_config.sample_rate = 16000;
	c.feat_config.feature_dim = 80;
	c.model_config.transducer.encoder = encoder.c_str();
	c.model_config.transducer.decoder = decoder.c_str();
	c.model_config.transducer.joiner = joiner.c_str();
	c.model_config.model_type = "nemo_transducer";
	c.model_config.tokens = tokens.c_str();
	c.model_config.num_threads = static_cast<int>(std::clamp(std::thread::hardware_concurrency() / 2, 1u, 8u));
	c.model_config.provider = "cpu";
	c.decoding_method = "greedy_search";
	e.rec = e.create(&c);
	if (!e.rec) e.error = "the speech model can't be loaded";
	Log(e.rec ? "speech model ready" : e.error);
	return e.rec != nullptr;
}
static bool StartVoices() // (with the lock) the model that tells voices apart
{
	Ears& e = s_ears;
	if (e.voiceTried) return e.voice != nullptr;
	e.voiceTried = true;
	StartEars(); // (it loads the library)
	std::error_code ec;
	if (!e.voiceCreate || !e.voiceDim || !e.voiceStream || !e.voiceAccept || !e.voiceEnd || !e.voiceRun || !e.voiceFree || !e.voiceStreamFree || !fs::exists(s_home / "models" / "voices.onnx", ec)) { Log("no model for voices"); return false; }
	const string model = ModelPath(s_home / "models" / "voices.onnx");
	SherpaOnnxSpeakerEmbeddingExtractorConfig c;
	memset(&c, 0, sizeof c);
	c.model = model.c_str();
	c.num_threads = static_cast<int>(std::clamp(std::thread::hardware_concurrency() / 2, 1u, 4u));
	c.provider = "cpu";
	e.voice = e.voiceCreate(&c);
	Log(e.voice ? "voice model ready" : "the voice model can't be loaded");
	return e.voice != nullptr;
}
static std::mutex s_alignLock;
static ps_decoder_t* s_align = nullptr;
static ps_decoder_t* Aligner() // (with the lock)
{
	if (s_align) return s_align;
	err_set_loglevel(ERR_FATAL);
	ps_config_t* const c = ps_config_init(nullptr);
	const string hmm = ModelPath(s_home / "models" / "phones"), dict = ModelPath(s_home / "models" / "english.dict");
	ps_config_set_str(c, "hmm", hmm.c_str());
	ps_config_set_str(c, "dict", dict.c_str());
	ps_config_set_str(c, "lm", nullptr);
	ps_config_set_float(c, "beam", 1e-80);
	ps_config_set_float(c, "wbeam", 1e-60);
	ps_config_set_float(c, "pbeam", 1e-80);
	s_align = ps_init(c);
	Log(s_align ? "phone model ready" : "the phone model can't be loaded");
	return s_align;
}

// ---- the page ---------------------------------------------------------------------------------------------------------
static string s_token;
static std::atomic<int> s_watching{ 0 };
static std::atomic<bool> s_seen{ false };
static std::atomic<long long> s_leftAt{ 0 };
static long long Now() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
static void Bad(Response& r, const string& why, const int code = 400) { r.status = code; r.set_content("{\"error\":" + J(why) + "}", "application/json"); }
static string Stamp()
{
	const std::time_t t = std::time(nullptr);
	char b[32];
	std::strftime(b, sizeof b, "%Y-%m-%d_%H-%M-%S", std::localtime(&t));
	return b;
}
static bool Harmless(const string& p) // a path inside a folder
{
	if (p.empty() || p[0] == '/' || p.find("..") != string::npos || p.find_first_of(":\\*?\"<>|") != string::npos) return false;
	return std::none_of(p.begin(), p.end(), [](const unsigned char c) { return c < 32; });
}
static bool EndsWith(const string& a, const string& b) { return a.size() >= b.size() && a.compare(a.size() - b.size(), b.size(), b) == 0; }

static void Routes(httplib::Server& sv)
{
	sv.set_payload_max_length(1ull << 30);
	// only this page: right host, right key
	sv.set_pre_routing_handler([](const Request& q, Response& r) {
		const string host = q.get_header_value("Host");
		if (host.rfind("127.0.0.1:", 0) != 0) { Bad(r, "no", 403); return httplib::Server::HandlerResponse::Handled; }
		if (q.path.rfind("/api/", 0) == 0 && q.get_header_value("X-Key") != s_token && q.get_param_value("key") != s_token)
		{
			Bad(r, "no", 403);
			return httplib::Server::HandlerResponse::Handled;
		}
		r.set_header("Cache-Control", "no-store");
		return httplib::Server::HandlerResponse::Unhandled;
	});
	sv.set_mount_point("/", S(s_home / "app"));

	sv.Get("/api/alive", [](const Request&, Response& r) {
		s_watching++;
		s_seen = true;
		r.set_chunked_content_provider("text/event-stream",
			[](size_t, httplib::DataSink& sink) {
				std::this_thread::sleep_for(std::chrono::milliseconds(700));
				return sink.write(": \n\n", 4);
			},
			[](bool) { s_watching--; s_leftAt = Now(); });
	});
	sv.Get("/api/state", [](const Request&, Response& r) {
		const auto g = TheGame();
		std::error_code ec;
		const bool model = fs::exists(s_home / "models" / "encoder.int8.weights", ec) || fs::exists(s_home / "models" / "encoder.int8.weights.001", ec);
		r.set_content("{\"game\":" + (g ? J(S(g->data)) : string("null")) + ",\"mod\":" + J(g ? g->mod : "MD") + ",\"files\":"
			+ std::to_string(g ? g->files.size() : 0) + ",\"packs\":" + std::to_string(g ? g->packs.size() : 0) + ",\"speech\":" + (model ? "true" : "false")
			+ ",\"home\":" + J(S(s_home)) + "}", "application/json");
	});
	sv.Post("/api/game", [](const Request& q, Response& r) {
		string data = q.get_param_value("path"), mod = q.has_param("mod") ? q.get_param_value("mod") : "MD";
		if (data.empty()) { const auto g = TheGame(); if (g) data = S(g->data); }
		if (!Harmless(mod)) return Bad(r, "no such mod");
		std::error_code ec;
		fs::path p = U(data);
		if (Lower(S(p.filename())) == "md" || Lower(S(p.filename())) == "base") p = p.parent_path();
		if (!fs::is_directory(p / "base", ec) && fs::is_directory(p / "GameData" / "base", ec)) p /= "GameData";
		if (!OpenGame(p, mod)) return Bad(r, "There is no base folder in there. Choose the GameData folder of Jedi Academy.");
		WriteAll(s_home / "settings.txt", "game=" + S(p) + "\nmod=" + mod + "\n");
		r.set_content("{}", "application/json");
	});
	sv.Get("/api/list", [](const Request& q, Response& r) {
		const auto g = TheGame();
		if (!g) return Bad(r, "no game");
		const string pre = Lower(q.get_param_value("in"));
		std::vector<string> ends;
		std::stringstream ss(Lower(q.get_param_value("ends")));
		for (string e; std::getline(ss, e, ',');) ends.push_back(e);
		string o = "[";
		for (auto it = g->files.lower_bound(pre); it != g->files.end() && it->first.compare(0, pre.size(), pre) == 0; ++it)
		{
			if (!ends.empty() && std::none_of(ends.begin(), ends.end(), [&](const string& e) { return EndsWith(it->first, e); })) continue;
			if (o.size() > 1) o += ',';
			o += "[" + J(it->second.real) + "," + J(it->second.pack < 0 ? "" : g->packs[static_cast<size_t>(it->second.pack)]->name) + "," + std::to_string(it->second.size) + "]";
		}
		r.set_content(o + "]", "application/json");
	});
	sv.Get("/api/file", [](const Request& q, Response& r) {
		const auto g = TheGame();
		string out;
		const uint64_t max = strtoull(q.get_param_value("max").c_str(), nullptr, 10);
		if (!g || !ReadGame(*g, q.get_param_value("path"), out, max)) return Bad(r, "not there", 404);
		r.set_content(std::move(out), "application/octet-stream");
	});
	sv.Get("/api/cat", [](const Request& q, Response& r) { // all text files of a folder: \x01name\n text
		const auto g = TheGame();
		if (!g) return Bad(r, "no game");
		const string pre = Lower(q.get_param_value("in")), end = Lower(q.get_param_value("ends"));
		string o, one;
		for (auto it = g->files.lower_bound(pre); it != g->files.end() && it->first.compare(0, pre.size(), pre) == 0; ++it)
		{
			if (!EndsWith(it->first, end) || !ReadGame(*g, it->first, one)) continue;
			for (char& c : one) if (static_cast<unsigned char>(c) > 126 || c == 1) c = '?';
			o += "\x01" + it->first + "\n" + one + "\n";
		}
		r.set_content(std::move(o), "text/plain");
	});
	// an mp3 as the game's own decoder has it: from the first frame, nothing trimmed
	sv.Post("/api/mp3", [](const Request& q, Response& r) {
		mp3dec_t d;
		mp3dec_init(&d);
		const auto* p = reinterpret_cast<const uint8_t*>(q.body.data());
		int left = static_cast<int>(q.body.size()), rate = 0;
		string out;
		short pcm[MINIMP3_MAX_SAMPLES_PER_FRAME];
		while (left > 0)
		{
			mp3dec_frame_info_t info;
			const int n = mp3dec_decode_frame(&d, p, left, pcm, &info);
			if (!info.frame_bytes) break;
			p += info.frame_bytes;
			left -= info.frame_bytes;
			if (!n) continue;
			if (!rate) rate = info.hz;
			for (int i = 0; i < n; i++)
			{
				const int s = info.channels == 2 ? (pcm[i * 2] + pcm[i * 2 + 1]) / 2 : pcm[i];
				const short v = static_cast<short>(s);
				out.append(reinterpret_cast<const char*>(&v), 2);
			}
		}
		if (!rate) return Bad(r, "This mp3 can't be read.");
		r.set_header("X-Rate", std::to_string(rate));
		r.set_content(std::move(out), "application/octet-stream");
	});
	sv.Post("/api/asr", [](const Request& q, Response& r) { // 16 kHz, 16 bit
		std::lock_guard<std::mutex> l(s_ears.lock);
		if (!StartEars()) return Bad(r, s_ears.error, 500);
		const auto* in = reinterpret_cast<const int16_t*>(q.body.data());
		std::vector<float> x(q.body.size() / 2);
		for (size_t i = 0; i < x.size(); i++) x[i] = static_cast<float>(in[i]) / 32768.0f;
		if (x.size() < 1600) return r.set_content("{\"tokens\":[],\"text\":\"\"}", "application/json");
		const SherpaOnnxOfflineStream* const st = s_ears.stream(s_ears.rec);
		s_ears.accept(st, 16000, x.data(), static_cast<int32_t>(x.size()));
		s_ears.decode(s_ears.rec, st);
		const SherpaOnnxOfflineRecognizerResult* const res = s_ears.result(st);
		string o = "{\"text\":" + J(res && res->text ? res->text : "") + ",\"tokens\":[";
		if (res && res->tokens_arr && res->timestamps)
		{
			for (int i = 0; i < res->count; i++)
			{
				char t[32];
				snprintf(t, sizeof t, ",%.3f]", res->timestamps[i]);
				o += (i ? ",[" : "[") + J(res->tokens_arr[i]) + t;
			}
		}
		if (res) s_ears.freeResult(res);
		s_ears.freeStream(st);
		r.set_content(o + "]}", "application/json");
	});
	sv.Post("/api/voices", [](const Request& q, Response& r) { // at=from-to,from-to ... (samples, _ joins); the body 16 kHz 16 bit -> one vector each
		std::lock_guard<std::mutex> l(s_ears.lock);
		if (!StartVoices()) return Bad(r, "models/voices.onnx can't be loaded", 500);
		const auto* in = reinterpret_cast<const int16_t*>(q.body.data());
		const long long n = static_cast<long long>(q.body.size() / 2);
		const int dim = s_ears.voiceDim(s_ears.voice);
		std::stringstream at(q.get_param_value("at"));
		string o = "[";
		for (string one; std::getline(at, one, ',');)
		{
			std::vector<float> x;
			std::stringstream parts(one);
			for (string p; std::getline(parts, p, '_');)
			{
				char* end = nullptr;
				long long a = strtoll(p.c_str(), &end, 10), b = *end == '-' ? strtoll(end + 1, nullptr, 10) : 0;
				a = std::clamp(a, 0ll, n);
				b = std::clamp(b, a, n);
				for (long long i = a; i < b; i++) x.push_back(static_cast<float>(in[i]) / 32768.0f);
			}
			o += o.size() > 1 ? "," : "";
			if (x.size() < 3200) { o += "null"; continue; }
			const SherpaOnnxOnlineStream* const st = s_ears.voiceStream(s_ears.voice);
			s_ears.voiceAccept(st, 16000, x.data(), static_cast<int32_t>(x.size()));
			s_ears.voiceEnd(st);
			const float* const v = s_ears.voiceRun(s_ears.voice, st);
			o += v ? "[" : "null";
			for (int i = 0; v && i < dim; i++) { char b[24]; snprintf(b, sizeof b, "%s%.4f", i ? "," : "", v[i]); o += b; }
			o += v ? "]" : "";
			if (v) s_ears.voiceFree(v);
			s_ears.voiceStreamFree(st);
		}
		r.set_content(o + "]", "application/json");
	});
	sv.Get("/api/say", [](const Request& q, Response& r) { // how words are spoken: "w=a b c" -> {a:"AH",...}, unknown ones missing
		std::lock_guard<std::mutex> l(s_alignLock);
		ps_decoder_t* const d = Aligner();
		if (!d) return Bad(r, "models/phones can't be loaded", 500);
		std::stringstream ss(q.get_param_value("w"));
		string o = "{";
		for (string w; ss >> w;)
		{
			char* const p = ps_lookup_word(d, w.c_str());
			if (!p) continue;
			o += (o.size() > 1 ? "," : "") + J(w) + ":" + J(p);
			free(p);
		}
		r.set_content(o + "}", "application/json");
	});
	sv.Post("/api/align", [](const Request& q, Response& r) { // text=words, say=own:P H|other:P H; the body 16 kHz 16 bit
		std::lock_guard<std::mutex> l(s_alignLock);
		ps_decoder_t* const d = Aligner();
		if (!d) return Bad(r, "models/phones can't be loaded", 500);
		std::stringstream own(q.get_param_value("say"));
		for (string one; std::getline(own, one, '|');)
		{
			const size_t c = one.find(':');
			if (c == string::npos || !c) continue;
			const string w = one.substr(0, c);
			char* const had = ps_lookup_word(d, w.c_str());
			if (had) free(had);
			else ps_add_word(d, w.c_str(), one.substr(c + 1).c_str(), 1);
		}
		const auto* in = reinterpret_cast<const int16_t*>(q.body.data());
		const size_t n = q.body.size() / 2;
		bool ok = n > 800 && ps_set_align_text(d, q.get_param_value("text").c_str()) == 0;
		for (int pass = 0; ok && pass < 2; pass++)
		{
			if (pass) ok = ps_set_alignment(d, nullptr) == 0;
			if (!ok) break;
			ok = ps_start_utt(d) == 0;
			if (ok) { ps_process_raw(d, in, n, FALSE, TRUE); ps_end_utt(d); }
		}
		ps_alignment_t* const al = ok ? ps_get_alignment(d) : nullptr;
		if (!al) return Bad(r, "no alignment", 422);
		string o = "[";
		for (ps_alignment_iter_t* w = ps_alignment_words(al); w; w = ps_alignment_iter_next(w))
		{
			int s = 0, du = 0;
			ps_alignment_iter_seg(w, &s, &du);
			o += (o.size() > 1 ? "," : "") + string("{\"w\":") + J(ps_alignment_iter_name(w)) + ",\"s\":" + std::to_string(s) + ",\"d\":" + std::to_string(du) + ",\"p\":[";
			bool first = true;
			for (ps_alignment_iter_t* p = ps_alignment_iter_children(w); p; p = ps_alignment_iter_next(p))
			{
				int score = ps_alignment_iter_seg(p, &s, &du);
				o += (first ? "[" : ",[") + J(ps_alignment_iter_name(p)) + "," + std::to_string(s) + "," + std::to_string(du) + "," + std::to_string(score) + "]";
				first = false;
			}
			o += "]}";
		}
		r.set_content(o + "]", "application/json");
	});
	// saves a line into the mod's folder (a file that was there goes to backup/)
	sv.Post("/api/save", [](const Request& q, Response& r) {
		const auto g = TheGame();
		if (!g) return Bad(r, "no game");
		const string path = q.get_param_value("path"), low = Lower(path);
		static const char* const kinds[] = { ".lip", ".dir", ".wav", ".mp3" };
		if (!Harmless(path) || low.rfind("sound/", 0) != 0 || std::none_of(std::begin(kinds), std::end(kinds), [&](const char* k) { return EndsWith(low, k); }))
			return Bad(r, "Only sounds and their .lip and .dir files can be saved, under sound/.");
		const fs::path to = g->data / U(g->mod) / U(path);
		std::error_code ec;
		string old, kept;
		if (ReadAll(to, old) && old != q.body)
		{
			const fs::path b = s_home / "backup" / U(q.has_param("stamp") && Harmless(q.get_param_value("stamp")) ? q.get_param_value("stamp") : Stamp()) / U(path);
			if (!WriteAll(b, old)) return Bad(r, "The old file can't be kept, so nothing was changed.", 500);
			kept = S(b);
		}
		if (q.has_param("remove")) { if (fs::exists(to, ec)) fs::remove(to, ec); std::lock_guard<std::mutex> l(s_gameLock); const auto it = s_game->files.find(low); if (it != s_game->files.end() && it->second.pack < 0) s_game->files.erase(it); r.set_content("{}", "application/json"); return; }
		if (!WriteAll(to, q.body)) return Bad(r, "Can't write " + S(to), 500);
		string over;
		{
			std::lock_guard<std::mutex> l(s_gameLock);
			Entry& e = s_game->files[low];
			if (e.pack >= 0) over = s_game->packs[static_cast<size_t>(e.pack)]->name; // the game takes that one, not ours
			else { e.size = q.body.size(); e.real = path; e.loose = to; }
		}
		r.set_content("{\"to\":" + J(S(to)) + ",\"kept\":" + J(kept) + ",\"hiddenBy\":" + J(over) + "}", "application/json");
	});
	// the program's own files: projects/*.f9p, profiles.json, words.json
	const auto own = [](const string& n) { return Harmless(n) && (n == "profiles.json" || n == "words.json" || n == "options.json" || (n.rfind("projects/", 0) == 0 && EndsWith(n, ".f9p"))); };
	sv.Get("/api/own", [own](const Request& q, Response& r) {
		string out;
		if (!own(q.get_param_value("name")) || !ReadAll(s_home / U(q.get_param_value("name")), out)) return Bad(r, "not there", 404);
		r.set_content(std::move(out), "application/octet-stream");
	});
	sv.Post("/api/own", [own](const Request& q, Response& r) {
		if (!own(q.get_param_value("name"))) return Bad(r, "no such file");
		if (!WriteAll(s_home / U(q.get_param_value("name")), q.body)) return Bad(r, "Can't write into the program's folder.", 500);
		r.set_content("{}", "application/json");
	});
	sv.Get("/api/projects", [](const Request&, Response& r) {
		std::error_code ec;
		std::vector<std::pair<fs::file_time_type, string>> all;
		for (fs::directory_iterator it(s_home / "projects", ec), end; it != end; it.increment(ec))
		{
			if (ec) break;
			if (it->path().extension() == ".f9p") all.emplace_back(it->last_write_time(ec), S(it->path().stem()));
		}
		std::sort(all.rbegin(), all.rend());
		string o = "[";
		for (const auto& a : all) o += (o.size() > 1 ? "," : "") + J(a.second);
		r.set_content(o + "]", "application/json");
	});
	// a language model on this computer (LM Studio, Ollama, llama.cpp ...): the page can't ask it itself
	sv.Post("/api/model", [](const Request& q, Response& r) {
		string host = q.get_param_value("host");
		const string path = q.get_param_value("path");
		if (host.empty()) host = "127.0.0.1:1234";
		if (host.rfind("127.0.0.1:", 0) != 0 && host.rfind("localhost:", 0) != 0) return Bad(r, "only a model on this computer");
		if (path != "/v1/models" && path != "/v1/chat/completions") return Bad(r, "no");
		httplib::Client c("http://" + host);
		c.set_connection_timeout(1);
		c.set_read_timeout(600);
		const auto a = q.body.empty() ? c.Get(path) : c.Post(path, q.body, "application/json");
		if (!a) return Bad(r, "No language model answers on " + host + ".", 502);
		r.status = a->status;
		r.set_content(a->body, "application/json");
	});
	sv.Post("/api/show", [](const Request& q, Response& r) { // opens the folder of a saved line
#ifdef _WIN32
		const auto g = TheGame();
		const string what = q.get_param_value("what");
		fs::path p = what == "projects" ? s_home / "projects" : g ? g->data / U(g->mod) / "sound" / "cine" : s_home;
		std::error_code ec;
		fs::create_directories(p, ec);
		ShellExecuteW(nullptr, L"open", p.make_preferred().c_str(), nullptr, nullptr, SW_SHOWNORMAL);
#else
		(void)q;
#endif
		r.set_content("{}", "application/json");
	});
}

#ifdef _WIN32
static fs::path Browser()
{
	for (const wchar_t* exe : { L"msedge.exe", L"chrome.exe", L"brave.exe" })
	{
		for (const HKEY root : { HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE })
		{
			wchar_t b[1024];
			DWORD n = sizeof b;
			const std::wstring key = std::wstring(L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\") + exe;
			std::error_code ec;
			if (RegGetValueW(root, key.c_str(), nullptr, RRF_RT_REG_SZ, nullptr, b, &n) == ERROR_SUCCESS && fs::exists(b, ec)) return b;
		}
	}
	return {};
}
static void OpenWindow(const string& url)
{
	const fs::path b = Browser();
	const std::wstring u(url.begin(), url.end());
	if (!b.empty())
	{
		std::wstring cmd = L"\"" + b.wstring() + L"\" --app=\"" + u + L"\" --user-data-dir=\"" + (s_home / "window").make_preferred().wstring()
			+ L"\" --window-size=1600,980 --no-first-run --no-default-browser-check --disable-background-timer-throttling --autoplay-policy=no-user-gesture-required --disable-features=Translate";
		STARTUPINFOW si{};
		si.cb = sizeof si;
		PROCESS_INFORMATION pi{};
		if (CreateProcessW(nullptr, cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi))
		{
			CloseHandle(pi.hThread);
			CloseHandle(pi.hProcess);
			return;
		}
	}
	ShellExecuteW(nullptr, L"open", u.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}
int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int)
{
	wchar_t me[2048];
	GetModuleFileNameW(nullptr, me, 2048);
	s_home = fs::path(me).parent_path();
	int argc = 0;
	wchar_t** const argv = CommandLineToArgvW(GetCommandLineW(), &argc);
	const bool window = argc < 2 || wcscmp(argv[1], L"--serve");
#else
int main(int argc, char** argv)
{
	s_home = fs::canonical("/proc/self/exe").parent_path();
	const bool window = argc < 2 || strcmp(argv[1], "--serve");
#endif
	std::error_code ec;
	fs::remove(s_home / "log.txt", ec);
	Log("Face9 Animator, " + Stamp());
	std::random_device rd;
	for (int i = 0; i < 4; i++) { char b[16]; snprintf(b, sizeof b, "%08x", rd()); s_token += b; }
#ifndef _WIN32
	if (const char* k = getenv("F9KEY")) s_token = k;
#endif
	string set;
	ReadAll(s_home / "settings.txt", set);
	fs::path game = U(Setting(set, "game"));
	string mod = Setting(set, "mod");
	if (mod.empty()) mod = "MD";
	if (game.empty() || !fs::is_directory(game / "base", ec)) game = FindGame();

	httplib::Server sv;
	Routes(sv);
	int port = 0;
#ifndef _WIN32
	if (const char* p = getenv("F9PORT")) { port = atoi(p); sv.bind_to_port("127.0.0.1", port); }
#endif
	if (!port) port = sv.bind_to_any_port("127.0.0.1");
	if (port <= 0)
	{
		Log("no port");
#ifdef _WIN32
		MessageBoxW(nullptr, L"No free port on this computer.", L"Face9 Animator", MB_ICONERROR);
#endif
		return 1;
	}
	const string url = "http://127.0.0.1:" + std::to_string(port) + "/index.html?key=" + s_token;
	if (!window) { WriteAll(s_home / "url.txt", url); }
	std::thread run([&] { sv.listen_after_bind(); });
	std::thread([] { std::lock_guard<std::mutex> l(s_ears.lock); StartEars(); }).detach(); // (loading takes a few seconds, so at once)
	if (!game.empty()) OpenGame(game, mod);
#ifdef _WIN32
	if (window) OpenWindow(url);
#endif
	// the window is closed: gone
	const long long since = Now();
	while (window)
	{
		std::this_thread::sleep_for(std::chrono::milliseconds(500));
		if (s_seen ? s_watching <= 0 && Now() - s_leftAt > 6000 : Now() - since > 180000) break;
	}
	if (!window) while (true) std::this_thread::sleep_for(std::chrono::seconds(60));
	Log("closed");
	std::_Exit(0); // (streams and models needn't be taken down)
}
