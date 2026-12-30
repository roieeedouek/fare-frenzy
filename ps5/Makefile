# Fare Frenzy for PS5 homebrew.
#   make linux   desktop build, for testing         -> build/linux/farefrenzy
#   make ps5     needs PS5_PAYLOAD_SDK (with the pacbrew SDL2 and Mesa packages) -> build/ps5/eboot.elf
#   make check   headless test run on a PC
#   make package the folder to copy to the console -> dist/PPSA96284 and dist/FareFrenzy.zip
SRC := $(wildcard src/*.cpp)
FLAGS := -std=c++17 -O2 -g1 -Wall -Wextra -Wno-unused-function -Wno-unused-parameter -Wno-missing-field-initializers -Isrc -Ithird_party -MMD -MP
LOBJ := $(SRC:src/%.cpp=build/linux/%.o)
POBJ := $(SRC:src/%.cpp=build/ps5/%.o)

SDL_CFLAGS ?= $(shell sdl2-config --cflags)
SDL_LIBS ?= $(shell sdl2-config --libs)

H := $(PS5_PAYLOAD_SDK)/target/user/homebrew
PCXX := $(PS5_PAYLOAD_SDK)/bin/prospero-clang++
PLIBS := $(H)/lib/libSDL2.a -liconv -lSceSystemService -lSceUserService -lScePad -lSceAudioOut -lsamplerate -lSceVideoOut
MESA := libGL.so.1 libEGL.so.1 libgallium-26.2.0.so libvulkan.so.1

linux: build/linux/farefrenzy
ps5: build/ps5/eboot.elf

build/linux/%.o: src/%.cpp
	@mkdir -p $(@D)
	env -u LD_LIBRARY_PATH $(CXX) $(FLAGS) -DFF_TEST $(SDL_CFLAGS) $(XFLAGS) -c $< -o $@
build/linux/farefrenzy: $(LOBJ)
	env -u LD_LIBRARY_PATH $(CXX) $(XFLAGS) $^ $(SDL_LIBS) -o $@

build/ps5/%.o: src/%.cpp
	@mkdir -p $(@D)
	$(PCXX) $(FLAGS) -I$(H)/include/SDL2 -I$(H)/include -c $< -o $@
build/ps5/eboot.elf: $(POBJ)
	$(PCXX) $^ $(PLIBS) -Wl,--export-dynamic-symbol=pthread_create -o $@

# a console build that plays test.txt from its own folder, takes screenshots and quits
build/ps5test/%.o: src/%.cpp
	@mkdir -p $(@D)
	$(PCXX) $(FLAGS) -DFF_TEST -I$(H)/include/SDL2 -I$(H)/include -c $< -o $@
build/ps5test/eboot.elf: $(SRC:src/%.cpp=build/ps5test/%.o)
	$(PCXX) $^ $(PLIBS) -Wl,--export-dynamic-symbol=pthread_create -o $@

app/assets.bin:
	cd .. && node ps5/tools/bake.mjs

# The home screen title around the game: see title/host.c and title/start.c.
T := third_party/native_title
SDKLIB := $(PS5_PAYLOAD_SDK)/target/lib
HOSTCXX := env -u LD_LIBRARY_PATH $(CXX) -std=c++20 -O2
build/title/tool: $(wildcard $(T)/*.cpp $(T)/*.hpp)
	@mkdir -p $(@D)
	$(HOSTCXX) $(filter-out %/libc_builder.cpp,$(wildcard $(T)/*.cpp)) -lz -o $@
build/title/libc.prx: build/title/tool $(T)/libc_builder.cpp
	$(HOSTCXX) $(T)/libc_builder.cpp -o build/title/libc_builder
	build/title/libc_builder $(T)/runtime/api-surface.txt $(T)/runtime/imports.txt build/title/libc.elf
	$< self --sign --in build/title/libc.elf --out $@
build/title/eboot.bin: title/host.c build/title/tool
	$(PS5_PAYLOAD_SDK)/bin/prospero-clang -O2 -Wall -fPIC -ffreestanding -fno-stack-protector -fasynchronous-unwind-tables -fvisibility=hidden -c $< -o build/title/host.o
	$(PS5_PAYLOAD_SDK)/bin/prospero-lld -T $(T)/ps5-pie.ld --eh-frame-hdr --version-script $(T)/app-symbols.map -e _start -pie -o build/title/pie.elf build/title/host.o --as-needed $(SDKLIB)/*.so
	build/title/tool link --in build/title/pie.elf --out build/title/eboot.elf --stub-dir $(SDKLIB) --module-sdk 0x02000009 --companion-sdk 0x08050001 --file-name eboot.elf
	build/title/tool self --sign --in build/title/eboot.elf --out $@ --magic 0x1D3D154F
build/title/start.elf: title/start.c $(wildcard title/loader/*)
	@mkdir -p $(@D)
	$(PS5_PAYLOAD_SDK)/bin/prospero-clang -O2 -o $@ title/start.c title/loader/elfldr.c title/loader/pt.c
	$(PS5_PAYLOAD_SDK)/bin/prospero-strip --strip-debug $@

D := dist/PPSA96284
package: build/ps5/eboot.elf build/title/eboot.bin build/title/start.elf build/title/libc.prx app/assets.bin
	rm -rf dist && mkdir -p $(D)/sce_sys $(D)/sce_module
	cp app/assets.bin app/THIRD_PARTY.txt build/title/eboot.bin build/title/start.elf $(D)/
	cp -r app/licenses $(D)/
	cp build/title/libc.prx $(D)/sce_module/
	cp app/sce_sys/icon0.png title/param.json $(D)/sce_sys/
	$(PS5_PAYLOAD_SDK)/bin/prospero-strip --strip-debug -o $(D)/eboot.elf build/ps5/eboot.elf
	cp -L $(MESA:%=$(H)/lib/%) $(D)/
	cd dist && zip -qr FareFrenzy.zip PPSA96284

# plays the game headless on a PC, no console needed
check: linux app/assets.bin
	env -u LD_LIBRARY_PATH SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy build/linux/farefrenzy $(CURDIR)/test/play.txt
	env -u LD_LIBRARY_PATH SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy build/linux/farefrenzy $(CURDIR)/test/trials.txt
	env -u LD_LIBRARY_PATH SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy build/linux/farefrenzy $(CURDIR)/test/school.txt
	env -u LD_LIBRARY_PATH SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy build/linux/farefrenzy $(CURDIR)/test/sea.txt

clean:
	rm -rf build dist
.PHONY: linux ps5 package check clean
-include $(LOBJ:.o=.d) $(POBJ:.o=.d) $(SRC:src/%.cpp=build/ps5test/%.d)
