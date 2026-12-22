"use strict";

/*
Copyright (C) 2019 Damien Nicolet

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as
    published by the Free Software Foundation, either version 3 of the
    License, or (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

angular.module('nwas', ['ngSanitize', 'pascalprecht.translate']).controller('main', function($scope, $http, apps, $translate) {

  $scope.locale = $translate.use();
  $scope.wallpaper = null;
  $scope.apps = apps;
  $scope.selectedApps = [];
  $scope.customFiles = [];
  $scope.webUSB = typeof navigator.usb !== 'undefined';
  $scope.installText = "ERASE"
  $scope.installed = null;
  $scope.reading = false;

  $scope.reload = function reload() {
    document.location.reload();
  }

  function reloadInstallText() {
    if($scope.canKeepInstalled()) {
      $scope.installText = "APPLY_CHANGES";
    } else if($scope.selectedApps.length > 0 || $scope.customFiles.length > 0 || $scope.wallpaper != null) {
      $scope.installText = "ERASE_AND_INSTALL";
    } else {
      $scope.installText = "ERASE";
    }
  }

  // Without a reliable list of what is installed, everything gets replaced
  $scope.canKeepInstalled = function canKeepInstalled() {
    return $scope.installed != null && !$scope.installed.damaged;
  };

  // What will happen to an installed file: "KEEP", "REMOVE" or "REPLACE"
  $scope.installedAction = function installedAction(file) {
    if(file.removed) {
      return "REMOVE";
    }
    let replaced = $scope.selectedApps.some(e => e.name == file.name)
      || $scope.customFiles.some(e => e.name == file.name)
      || ($scope.wallpaper != null && file.name == "wallpaper.obm");
    return replaced ? "REPLACE" : "KEEP";
  };

  $scope.hasChanges = function hasChanges() {
    return $scope.selectedApps.length > 0 || $scope.customFiles.length > 0 || $scope.wallpaper != null
      || $scope.installed.files.some(e => e.removed);
  };

  $scope.$watch('installed', function() {
    reloadInstallText();
  });

  $scope.$watch('selectedApps', function() {
    reloadInstallText();
  }, true);

  $scope.$watch('customFiles', function() {
    reloadInstallText();
  }, true);

  $scope.$watch('wallpaper', function() {
    reloadInstallText();
  }, true);

  $scope.addApplication = function addApplication(app) {
    if($scope.selectedApps.indexOf(app) < 0) {
      $scope.selectedApps.push(app);
    }
  };

  $scope.setWallpaper = function setWallpaper(el) {
    let file = el[0].files[0];
    el.value = null;
    let reader = new FileReader();

    reader.addEventListener("load", function() {
        let img = document.createElement('img');
        img.onload = function () {
          $scope.$apply(function () {
            let cropperDiv = document.getElementById("cropperDiv");
            cropperDiv.innerText = "";
            cropperDiv.appendChild(img);
            $('#imageModal').modal('show');
            img.style = "max-width: 100%;";

            $scope.wallpaper = {
              name: file.name,
              cropper: new Cropper(img, {
                aspectRatio: 320 / 222,
                viewMode: 1
              })
            };
          });
        };
        img.src = reader.result;
    }, false);

    if (file) {
      reader.readAsDataURL(file);
    }
  };

  $scope.saveCroppedWallpaper = function saveCroppedWallpaper() {
    // Resize image
    var canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d');
    canvas.width = 320;
    canvas.height = 222;

    ctx.drawImage($scope.wallpaper.cropper.getCroppedCanvas(), 0, 0, 320, 222);

    $scope.wallpaper = {
      name: $scope.wallpaper.name,
      imagesrc: canvas.toDataURL("image/png")
    };
    document.getElementById("wallpaper-name").innerText = $scope.wallpaper.name;
    $('#imageModal').modal('hide');
  }

  $scope.removeWallpaper = function removeWallpaper() {
    $scope.wallpaper = null;
    document.getElementById("wallpaper-file-input").value = null;
    $translate("WALLPAPER_FILE").then(function (translatedValue) {
      document.getElementById("wallpaper-name").innerText = translatedValue;
    });
  };

  $scope.removeApplication = function removeApplication(app) {
    let index = $scope.selectedApps.indexOf(app);
    if(index >= 0) {
      $scope.selectedApps.splice(index, 1);
    }
  };

  $scope.removeFile = function removeFile(file) {
    let index = $scope.customFiles.indexOf(file);
    if(index >= 0) {
      $scope.customFiles.splice(index, 1);
    }
  };

  let link = function link(app, linkerScript) {
    let output;
    return new Promise(function (resolve, reject) {
      let linkModule = {
        arguments: ["/input.elf", "-o", "/output.elf", "-T", "/linker.ld"],
        preRun: [ () => {
          linkModule.FS.writeFile("/linker.ld", linkerScript);
          linkModule.FS.createPreloadedFile("/", "input.elf", "apps/" + app.name + "/app.elf", true, true);
        }],
        postRun: [ () => {
          output = linkModule.FS.readFile("/output.elf");
        }]
      };
      ld(linkModule).then( () => {
        let objcopyModule = {
          arguments: ["-O", "binary", "/input.elf", "/output.bin"],
          preRun: [ () => {
              objcopyModule.FS.writeFile("/input.elf", output);
          }],
          postRun: [ () => {
              resolve(objcopyModule.FS.readFile("/output.bin"));
          }]
        };
        objcopy(objcopyModule);
      });
    });
  };

  let loadLinkerScript = function loadLinkerScript() {
    return new Promise(function(resolve, reject) {
      $http.get("apps/external.ld", {responseType: "text"})
        .then(function successCallback(response) {
          resolve(response.data);
        }, function errorCallback(response) {
          reject("Unable to download linker script");
        });
    });
  }
/*
  let inlineImage = function inlineImage(app) {
    let img = new Image();
    img.src = "apps/" + app.name + "/icon.png";

    let canvas = document.createElement('canvas');

    canvas.width = img.width;
    canvas.height = img.height;

    let context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    let imgd = context.getImageData(0, 0, img.width, img.height);

    let icon_rgba32 = new Uint32Array(imgd.data.buffer);
    let icon_rgba8888 = new Uint8Array(imgd.data.buffer);
    let icon_rgb565 = new Uint16Array(icon_rgba32.length);
    for(let i = 0; i < icon_rgba32.length; i++) {
      let r = icon_rgba8888[i * 4 + 0] / 255;
      let g = icon_rgba8888[i * 4 + 1] / 255;
      let b = icon_rgba8888[i * 4 + 2] / 255;
      let a = icon_rgba8888[i * 4 + 3] / 255;

      let br = r * a + 1 * (1 - a);
      let bg = g * a + 1 * (1 - a);
      let bb = b * a + 1 * (1 - a);

      let ir = Math.round(br * 0xFF);
      let ig = Math.round(bg * 0xFF);
      let ib = Math.round(bb * 0xFF);

      icon_rgb565[i] = (ir >> 3) << 11 | (ig >> 2) << 5 | (ib >> 3);
    }

    let final_data = new Uint8Array(icon_rgb565.buffer, icon_rgb565.byteOffset, icon_rgb565.byteLength);
    let compressed = lz4.makeBlock(final_data);

    return compressed;
  }
*/
  let normalizeTextFile = async function normalizeTextFile(file) {

    const replaceAtIndex = (str, index, chr) => {
      if(index > str.length-1) return str;
      return str.substring(0,index) + chr + str.substring(index+1);
    }

    let blob = new Blob([file.binary], {type:'text/plain'});
    return new Promise((resolve, reject) => {
      blob.text().then(text => {
        // TODO: Improve this, it is very inefficient
        text = text.replaceAll("’", "'")
        text = text.replaceAll(" «", '"')
        text = text.replaceAll(" »", '"')
        text = text.replaceAll("«", '"')
        text = text.replaceAll("»", '"')
        text = text.replaceAll("“", '"')
        text = text.replaceAll("”", '"')
        text = text.replaceAll("–", "-")
        text = text.replaceAll("œ", "oe")
        text = text.replaceAll("\r\n", "\n")
        text = text.replaceAll("\r", "\n")
        text = text.normalize('NFKD');

        let t = new TextEncoder("UTF-8").encode(text);
        resolve(t);
      });
    });
  };

  let fromPNGToOBM = function fromPNGToOBM(dataURL) {
    //OBM (Omega Bit Map) is the wallpaper format of Omega
    let img = new Image();
    img.src = dataURL;

    let canvas = document.createElement('canvas');

    canvas.width = img.width;
    canvas.height = img.height;

    let img_header32 = new Uint32Array(3);
    img_header32[0] = 466512775; //We use a "random" magic number
    img_header32[1] = canvas.width;
    img_header32[2] = canvas.height;

    let context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    let imgd = context.getImageData(0, 0, img.width, img.height);

    let img_rgba32 = new Uint32Array(imgd.data.buffer);
    let img_rgba8888 = new Uint8Array(imgd.data.buffer);
    let img_rgb565 = new Uint16Array(img_rgba32.length);
    for(let i = 0; i < img_rgba32.length; i++) {
      let r = img_rgba8888[i * 4 + 0] / 255;
      let g = img_rgba8888[i * 4 + 1] / 255;
      let b = img_rgba8888[i * 4 + 2] / 255;
      let a = img_rgba8888[i * 4 + 3] / 255;

      let br = r * a + 1 * (1 - a);
      let bg = g * a + 1 * (1 - a);
      let bb = b * a + 1 * (1 - a);

      let ir = Math.round(br * 0xFF);
      let ig = Math.round(bg * 0xFF);
      let ib = Math.round(bb * 0xFF);

      img_rgb565[i] = (ir >> 3) << 11 | (ig >> 2) << 5 | (ib >> 3);
    }


    let img_header8 = new Uint8Array(img_header32.buffer, img_header32.byteOffset, img_header32.byteLength);
    let img_data = new Uint8Array(img_rgb565.buffer, img_rgb565.byteOffset, img_rgb565.byteLength);

    let final_data = Uint8Array.from([...img_header8, ...img_data]);

    return final_data;
  }

  let buildArchive = async function buildArchive(applications, wallpaper, files) {
    if(applications.length == 0 && files.length == 0 && wallpaper == null) {
      return new Promise(function(resolve, reject) {
        resolve(new Uint8Array(0x200));
      });
    } else {
      let linkerScript = await loadLinkerScript();
      let address = 0;
      let tar = new tarball.TarWriter();

      for(let i = 0; i < applications.length; i++) {
        let app = applications[i];
        console.log("Processing", app.name, address);
        $scope.$apply(function() {
          $scope.lastAction = $translate.instant("PROCESSING") + " " + app.name;
        });
        let binary = await link(app, linkerScript.replace("(0)", "(" + address + ")"));
        address += 0x200 * Math.floor((binary.length + 1023) / 0x200);
        console.log("Taring", app.name)
        tar.addFileArrayBuffer(app.name, binary, {mode: "775"});

        let resp = await $http.get("apps/" + app.name + "/app.icon", {responseType: "arraybuffer"});

        files.push({
            name: app.name + ".icon",
            binary: resp.data
        });

      }
      if(wallpaper != null) {
        console.log("Inlining wallpaper");
        $scope.$apply(function() {
          $scope.lastAction = $translate.instant("ADDING") + " " + wallpaper.name;
        });
        files.push({
          name: "wallpaper.obm",
          binary: fromPNGToOBM(wallpaper.imagesrc)
        });
      }

      for(let i = 0; i < files.length; i++) {
        let file = files[i];
        console.log("Taring", file.name)
        $scope.$apply(function() {
          $scope.lastAction = $translate.instant("ADDING") + " " + file.name;
        });

        if(file.name.endsWith(".txt") || file.name.endsWith(".urt")) {
          console.log("Normalizing", file.name);
          let normalized = await normalizeTextFile(file);
          file = {
            name: file.name,
            binary: normalized
          };
        }
        tar.addFileArrayBuffer(file.name, file.binary, {mode: "664"});
      }

      console.log("Build archive done");
      return tar.write();
    }
  }

  let reportStats = async function reportStats(applications, wallpaper, type) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "https://externalstats.upsilon.yann.n1n1.xyz:8080/" + type + "/", true);
    xhr.setRequestHeader('Content-Type', 'application/json');

    let body = {};
    body["installations"] = 1;
    body["wallpaper_count"] = wallpaper ? 1 : 0;
    body["applications"] = {};
    for(let i = 0; i < applications.length; i++) {
      body["applications"][applications[i].name] = 1
    }

    console.log(body);

    xhr.send(JSON.stringify(body));
  }

  let uploadFile = async function uploadFile(selectedDevice, dfuDescriptor, file, manifest) {
    console.log("uploading", dfuDescriptor);
    let interfaces = dfu.findDeviceDfuInterfaces(selectedDevice);
    console.log("interfaces", interfaces);
    if (interfaces.length == 0) {
      throw "The selected device does not have any USB DFU interfaces.";
    }
    interfaces[0].name = dfuDescriptor;
    let device = new dfuse.Device(selectedDevice, interfaces[0]);
    console.log("device", device);
    await device.open();
    try {
      let status = await device.getStatus();
      if (status.state == dfu.dfuERROR) {
        await device.clearStatus();
      }
    } catch (error) {
      console.log("Failed to clear status");
    }
    device.logProgress = function(done, total) {
      console.log("progress", done, total);
      $scope.$apply(function() {
        $scope.progress = (done / total) * 100;
      })
    }
    device.logInfo = function(message) {
      console.log(message);
      $scope.$apply(function() {
        if(message.startsWith("Erasing")) {
          $scope.lastAction = $translate.instant("DFU_ERASING");
        } else if (message.startsWith("Copying")) {
          $scope.lastAction = $translate.instant("DFU_COPYING");
        } else if (message.startsWith("Wrote")) {
          $scope.lastAction = $translate.instant("DFU_WROTE");
        } else {
          $scope.lastAction = message;
        }
      })
    }
    await device.do_download(2048, file, manifest).then(
      () => {
        console.log("done", dfuDescriptor);
      },
      error => {
        throw error;
      }
    );
  }

  // Reading back what is installed. Nothing here writes to the flash memory.
  const APPS_START = 0x90200000;
  const APPS_MAX_SIZE = 0x90800000 - APPS_START;
  const TAR_BLOCK = 512;

  let connectedDevice = null;

  // Returns null if the block is not a valid tar header
  let parseTarHeader = function parseTarHeader(block) {
    let readString = (offset, size) => {
      let field = Array.from(block.subarray(offset, offset + size));
      let end = field.indexOf(0);
      return String.fromCharCode(...(end < 0 ? field : field.slice(0, end)));
    };

    if (readString(257, 5) != "ustar") {
      return null;
    }

    // The checksum is computed with its own field filled with spaces
    let checksum = 0;
    for (let i = 0; i < TAR_BLOCK; i++) {
      checksum += (i >= 148 && i < 156) ? 0x20 : block[i];
    }
    let size = parseInt(readString(124, 12), 8);
    if (parseInt(readString(148, 8), 8) != checksum || isNaN(size)) {
      return null;
    }

    let type = readString(156, 1);
    return {
      name: readString(0, 100),
      size: size,
      isFile: type == "0" || type == "",
      isDirectory: type == "5",
      mode: readString(100, 8).trim(),
      header: block,
      executable: (parseInt(readString(100, 8), 8) & 0o111) != 0
    };
  };

  let openForReading = async function openForReading(selectedDevice) {
    let interfaces = dfu.findDeviceDfuInterfaces(selectedDevice);
    if (interfaces.length == 0) {
      throw "The selected device does not have any USB DFU interfaces.";
    }
    console.log("Memory maps reported by the device", interfaces.map(e => e.name));
    interfaces[0].name = "@External Flash /0x90200000/32*064Kg,64*064Kg";

    let device = new dfuse.Device(selectedDevice, interfaces[0]);
    device.logInfo = function() {};
    device.logWarning = function() {};
    device.logProgress = function() {};
    try {
      await device.open();
      let status = await device.getStatus();
      if (status.state == dfu.dfuERROR) {
        await device.clearStatus();
      }
    } catch (error) {
      await device.close();
      throw error;
    }
    return device;
  };

  let readFlash = async function readFlash(device, offset, size) {
    device.startAddress = APPS_START + offset;
    let blob = await device.do_upload(2048, size);
    if (blob.size != size) {
      throw "Incomplete read: got " + blob.size + " bytes out of " + size;
    }
    return new Uint8Array(await blob.arrayBuffer());
  };

  // Only the headers are read, the content of the files is skipped
  let readInstalled = async function readInstalled(device) {
    let entries = [];
    let offset = 0;
    let damaged = false;

    while (offset + TAR_BLOCK <= APPS_MAX_SIZE) {
      let block = await readFlash(device, offset, TAR_BLOCK);
      if (block.every(e => e == 0) || block.every(e => e == 0xFF)) {
        break;
      }
      let entry = parseTarHeader(block);
      let next = entry && offset + TAR_BLOCK + Math.ceil(entry.size / TAR_BLOCK) * TAR_BLOCK;
      if (entry == null || next > APPS_MAX_SIZE || !(entry.isFile || entry.isDirectory)) {
        damaged = true;
        break;
      }
      entry.offset = offset;
      entries.push(entry);
      offset = next;
    }

    let files = entries.filter(e => e.isFile);
    // The icon of an application is not worth its own line
    for (let app of files.filter(e => e.executable)) {
      app.icon = files.find(e => e.name == app.name + ".icon");
    }
    let icons = files.map(e => e.icon);
    return {
      files: files.filter(e => !icons.includes(e)),
      size: offset,
      damaged: damaged
    };
  };

  let withCalculator = async function withCalculator(action) {
    if ($scope.reading) {
      return;
    }
    $scope.reading = true;
    $scope.readProgress = 0;
    delete $scope.readError;

    let device = null;
    let readError;
    try {
      if (connectedDevice == null) {
        connectedDevice = await navigator.usb.requestDevice({
          filters: [{
            vendorId: 0x0483,
            productId: 0xa291
          }]
        });
      }
      device = await openForReading(connectedDevice);
      await action(device);
    } catch (error) {
      console.log(error);
      connectedDevice = null;
      $scope.installed = null;
      // NotFoundError: the user closed the device picker
      if (error.name != "NotFoundError") {
        let message = error.message || String(error);
        readError = message.match("Unable to claim interface") ? $translate.instant("UNABLE_TO_CLAIM_INTERFACE") : message;
      }
    }
    if (device != null) {
      await device.close();
    }
    $scope.$apply(function() {
      $scope.reading = false;
      $scope.readError = readError;
    });
  };

  $scope.fetchInstalled = function fetchInstalled() {
    return withCalculator(async device => {
      $scope.installed = await readInstalled(device);
    });
  };

  $scope.downloadBackup = function downloadBackup() {
    return withCalculator(async device => {
      // List again, the content may have changed since the last time
      $scope.installed = await readInstalled(device);
      let size = $scope.installed.size;
      if (size == 0) {
        return;
      }

      device.logProgress = function(done, total) {
        $scope.$apply(function() {
          $scope.readProgress = total ? (done / total) * 100 : 0;
        });
      };
      let content = await readFlash(device, 0, size);

      // A tar archive ends with two empty blocks
      let blob = new Blob([content, new Uint8Array(2 * TAR_BLOCK)], {type: "application/x-tar"});
      let link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "external-backup.tar";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    });
  };

  if ($scope.webUSB) {
    navigator.usb.addEventListener("disconnect", event => {
      if (event.device === connectedDevice) {
        $scope.$applyAsync(function() {
          connectedDevice = null;
          $scope.installed = null;
        });
      }
    });
  }

  // Size taken in the archive, header included
  let tarSize = function tarSize(length) {
    return TAR_BLOCK + Math.ceil(length / TAR_BLOCK) * TAR_BLOCK;
  };

  // An application only runs at the address it was linked for. The ones from the
  // catalog are linked again when they move, the others have to stay in place.
  let placeApplications = async function placeApplications(kept, added, content) {
    let linkerScript = await loadLinkerScript();
    let inCatalog = entry => $scope.apps.find(e => e.name == entry.name);
    let fixed = kept.filter(e => !inCatalog(e));
    let movable = [
      ...kept.filter(inCatalog).map(e => ({name: e.name, app: inCatalog(e), entry: e})),
      ...added.map(e => ({name: e.name, app: e}))
    ];
    let placed = [];
    let cursor = 0;

    let fromEntry = entry => ({
      name: entry.name,
      mode: entry.mode,
      header: entry.header,
      binary: content.slice(entry.offset + TAR_BLOCK, entry.offset + TAR_BLOCK + entry.size)
    });

    let fill = async function fill(limit) {
      for (let candidate of movable.slice()) {
        if (candidate.size && cursor + tarSize(candidate.size) > limit) {
          continue;
        }
        let item;
        if (candidate.entry && candidate.entry.offset == cursor) {
          item = fromEntry(candidate.entry);
        } else {
          $scope.$apply(function() {
            $scope.lastAction = $translate.instant("PROCESSING") + " " + candidate.name;
          });
          item = {
            name: candidate.name,
            mode: "775",
            binary: await link(candidate.app, linkerScript.replace("(0)", "(" + cursor + ")"))
          };
          candidate.size = item.binary.length;
        }
        if (cursor + tarSize(item.binary.length) <= limit) {
          placed.push(item);
          cursor += tarSize(item.binary.length);
          movable.splice(movable.indexOf(candidate), 1);
        }
      }
    };

    for (let entry of fixed) {
      await fill(entry.offset);
      let gap = entry.offset - cursor;
      if (gap > 0) {
        if (placed.length == 0) {
          throw Error($translate.instant("CANNOT_MOVE", {name: entry.name}));
        }
        // Files follow each other in a tar, so the previous application is extended up to this one
        let previous = placed[placed.length - 1];
        let padded = new Uint8Array(Math.ceil(previous.binary.length / TAR_BLOCK) * TAR_BLOCK + gap);
        padded.set(previous.binary);
        previous.binary = padded;
        delete previous.header;
      }
      placed.push(fromEntry(entry));
      cursor = entry.offset + tarSize(entry.size);
    }
    await fill(Infinity);
    return placed;
  };

  let buildUpdatedArchive = async function buildUpdatedArchive(kept, content) {
    let items = await placeApplications(kept.filter(e => e.executable), $scope.selectedApps, content);

    let keptFiles = kept.filter(e => !e.executable);
    keptFiles.push(...kept.filter(e => e.icon).map(e => e.icon));
    // Same order as before, so that what does not move is not written again
    keptFiles.sort((a, b) => a.offset - b.offset);
    for (let entry of keptFiles) {
      items.push({
        name: entry.name,
        mode: entry.mode,
        header: entry.header,
        binary: content.slice(entry.offset + TAR_BLOCK, entry.offset + TAR_BLOCK + entry.size)
      });
    }

    for (let app of $scope.selectedApps) {
      let resp = await $http.get("apps/" + app.name + "/app.icon", {responseType: "arraybuffer"});
      items.push({name: app.name + ".icon", mode: "664", binary: resp.data});
    }
    if ($scope.wallpaper != null) {
      items.push({name: "wallpaper.obm", mode: "664", binary: fromPNGToOBM($scope.wallpaper.imagesrc)});
    }
    for (let file of $scope.customFiles) {
      let isText = file.name.endsWith(".txt") || file.name.endsWith(".urt");
      items.push({name: file.name, mode: "664", binary: isText ? await normalizeTextFile(file) : file.binary});
    }

    let size = 0;
    let archive = new Uint8Array(0);
    if (items.length > 0) {
      let tar = new tarball.TarWriter();
      for (let item of items) {
        tar.addFileArrayBuffer(item.name, item.binary, {mode: item.mode});
      }
      archive = await tar.write();
      for (let item of items) {
        if (item.header) {
          archive.set(item.header, size);
        }
        size += tarSize(item.binary.byteLength);
      }
    }

    // The two empty blocks hide whatever is left of the previous archive
    let result = new Uint8Array(size + 2 * TAR_BLOCK);
    result.set(archive.subarray(0, size));
    return result;
  };

  // Only erase and write the sectors that are different
  let writeChanges = async function writeChanges(device, archive, content) {
    const SECTOR = 0x10000;
    let ranges = [];
    let total = 0;
    for (let start = 0; start < archive.length; start += SECTOR) {
      let end = Math.min(start + SECTOR, archive.length);
      if (archive.subarray(start, end).every((e, i) => e === content[start + i])) {
        continue;
      }
      let last = ranges[ranges.length - 1];
      if (last && last.end == start) {
        last.end = end;
      } else {
        ranges.push({start: start, end: end});
      }
      total += end - start;
    }
    console.log("Writing", total, "bytes out of", archive.length, ranges);

    let setAction = key => $scope.$apply(function() {
      $scope.lastAction = $translate.instant(key);
    });
    device.logInfo = function(message) {
      if (message.startsWith("Erasing")) {
        setAction("DFU_ERASING");
      } else if (message.startsWith("Copying data from browser")) {
        setAction("DFU_COPYING");
      }
    };
    for (let range of ranges) {
      device.startAddress = APPS_START + range.start;
      await device.do_download(2048, archive.slice(range.start, range.end), false);
    }

    setAction("VERIFYING");
    for (let range of ranges) {
      let written = await readFlash(device, range.start, range.end - range.start);
      if (!written.every((e, i) => e === archive[range.start + i])) {
        throw Error($translate.instant("VERIFY_FAILED"));
      }
    }
    setAction("DFU_WROTE");
  };

  let applyChanges = async function applyChanges() {
    let selectedDevice = connectedDevice;
    let device = await openForReading(selectedDevice);
    try {
      device.logProgress = function(done, total) {
        $scope.$apply(function() {
          $scope.progress = total ? (done / total) * 100 : 0;
        });
      };
      $scope.$apply(function() {
        $scope.lastAction = $translate.instant("READING");
      });

      let describe = installed => JSON.stringify(installed.files.map(e => [e.name, e.size, e.offset]));
      let current = await readInstalled(device);
      if (current.damaged || describe(current) != describe($scope.installed)) {
        throw Error($translate.instant("INSTALLED_CHANGED"));
      }

      // Up to the end of the last sector, to be able to compare it
      let content = new Uint8Array(0);
      if (current.size > 0) {
        content = await readFlash(device, 0, Math.ceil(current.size / 0x10000) * 0x10000);
      }
      let kept = $scope.installed.files.filter(e => $scope.installedAction(e) == "KEEP");
      let archive = await buildUpdatedArchive(kept, content);
      checkArchiveSize(archive, selectedDevice);

      reportStats($scope.selectedApps, $scope.wallpaper, "installation_stats");
      await writeChanges(device, archive, content);
    } finally {
      await device.close();
    }
    $scope.$apply(function() {
      $scope.allDone = true;
      reportStats($scope.selectedApps, $scope.wallpaper, "successful_installation_stats");
    });
  };

  let checkArchiveSize = function checkArchiveSize(archive, selectedDevice) {
    // Add error when the destination address is bigger than the flash memory (8MB-2MB=6Mo, 0x90800000)
    if (archive.length > 0x90800000 - 0x90200000) {
      throw Error($translate.instant("TOO_MUCH_DATA"));
    }

    if (archive.length > 0x90400000 - 0x90200000 && dfu.findDeviceDfuInterfaces(selectedDevice).length == 1 && selectedDevice.productName == 'Upsilon Calculator') {
      // It's a version of upsilon with the bootloader, but the dfu is executed from a slot, so a part of the flash memory is locked
      throw Error($translate.instant("TOO_BIG_FILES"))
    }
  };

  let showUploadError = function showUploadError(error) {
    console.log(error);
    $scope.$apply(function() {
      if(error.message != undefined && error.message.match("Address .*? outside of memory map")) {
        $scope.error = $translate.instant("TOO_MUCH_FILES");
      }
      // Handle Unable to claim interface error
      else if(error.message != undefined && error.message.match("Unable to claim interface")) {
        $scope.error = $translate.instant("UNABLE_TO_CLAIM_INTERFACE");
      }
      else {
        $scope.error = error;
      }
      $scope.allDone = false;
    });
  };

  $scope.upload = function upload() {
    delete $scope.error;
    if ($scope.canKeepInstalled() && connectedDevice != null) {
      $scope.uploading = true;
      return applyChanges().catch(showUploadError);
    }
    navigator.usb.requestDevice({
      filters: [{
        vendorId: 0x0483,
        productId: 0xa291
      }]
    }).then(
      async selectedDevice => {
        console.log("Selected device", selectedDevice);
        $scope.$apply(function() {
          $scope.uploading = true;
        });
        let archive = await buildArchive($scope.selectedApps, $scope.wallpaper, $scope.customFiles);
        console.log("Archive", archive);

        checkArchiveSize(archive, selectedDevice);

        reportStats($scope.selectedApps, $scope.wallpaper, "installation_stats")

        await uploadFile(selectedDevice, "@External Flash /0x90200000/32*064Kg,64*064Kg", archive, false);

        $scope.$apply(function() {
          $scope.allDone = true;
          reportStats($scope.selectedApps, $scope.wallpaper, "successful_installation_stats")
        });
      }
    ).catch(showUploadError);
  };

  $scope.getFile = function getFile(el) {
    for (let i = 0; i < el[0].files.length; i++) {
      let file = el[0].files[i];
      let reader = new FileReader();

      reader.addEventListener("load", function() {
        $scope.$apply(function() {
          let found = $scope.customFiles.find(e => e.name == file.name);
          if(found) {
            console.log("replaced", file);
            found.binary = reader.result;
          } else {
            console.log("loaded", file);
            $scope.customFiles.push(
              {name: file.name, binary: reader.result}
            );
          }
          $(file).val("");
        })
      }, false);

      $scope.$apply(function() {
        if (file) {
          console.log("loading", file);
          reader.readAsArrayBuffer(file);
        }
      });
    }
  };

}).directive("ngFileSelect", function() {
  return {
    link: function($scope, el) {
      el.bind("change", function(e) {
        $scope.getFile(el);
      })
    }
  }

}).directive("ngWallpaperSelect", function() {
  return {
    link: function($scope, el) {
      el.bind("change", function(e) {
        $scope.setWallpaper(el);
      })
    }
  }

}).config(function ($translateProvider) {
  $translateProvider
    .translations('en', {
      TITLE: 'Unofficial N0110 application repository',
      LEAD: 'Here you will find some installable applications for a N110 calculator.',
      FIRMWARE: 'To install a compatible firmware on your calculator, please go ',
      DISCLAIM: 'For more information (or filling an issue) please go ',
      HERE: 'here',
      NO_WEB_USB: 'Your browser does not support WebUSB, please use',
      SELECTED_APPLICATIONS: 'Selected applications',
      REMOVE: 'Remove',
      CUSTOM_FILE: 'Custom file',
      INSTALLED: 'On your calculator',
      FETCH_INSTALLED: 'See what is installed',
      REFRESH: 'Refresh',
      BACKUP: 'Download a backup',
      READING: 'Reading, do not unplug the calculator...',
      NOTHING_INSTALLED: 'Nothing is installed.',
      APPLICATION: 'Application',
      SPACE_USED: 'Space used',
      INSTALLED_DAMAGED: 'Unrecognized data was found. The list and the backup may be incomplete, and installing will replace everything.',
      INSTALLED_HINT: 'Everything is kept unless you remove it. Download a backup before making changes.',
      KEEP: 'Keep',
      WILL_BE_REMOVED: 'Will be removed',
      WILL_BE_REPLACED: 'Will be replaced',
      APPLY_CHANGES: 'Apply changes',
      VERIFYING: 'Verifying',
      VERIFY_FAILED: 'What was written does not match what was sent. Please try again.',
      INSTALLED_CHANGED: 'The content of the calculator changed since it was listed. Nothing was written.',
      CANNOT_MOVE: '{{name}} is not in the catalog, so it cannot be moved, and nothing fits before it. Keep or add an application that fits before it, or remove it. Nothing was written.',
      ERASE: 'Erase',
      ERASE_AND_INSTALL: 'Erase and install',
      WALLPAPER: "Wallpaper",
      WALLPAPER_FILE: 'Image file',
      AVAILABLE_APPLICATIONS: 'Available applications',
      ADD: 'Add',
      ACKNOWLEDGMENTS: 'Acknowledgments',
      ALL_DONE: 'All done, click here to reload the page.',
      ERROR: 'An error occurred',
      PLEASE_RELOAD: 'Please reload the page',
      PROCESSING: "Processing",
      ADDING: "Adding",
      DFU_ERASING: "Erasing",
      DFU_COPYING: "Copying data",
      DFU_WROTE: "Done",
      TOO_MUCH_FILES: "Not enough space on the device",
      OR: "or",
      CROP_IMAGE_TITLE: "Crop wallpaper",
      CROP_IMAGE_SAVE: "Save",
      CANCEL: "Cancel",
      CONTINUE: "Continue",
      TOO_BIG_FILES: "You are writing a large amount of files to your calculator. If you are using a recent version of Upsilon, you must go through the bootloader (reset button on the back) to make sure that the files will not be written over running code.",
      UNABLE_TO_CLAIM_INTERFACE: "Unable to claim interface. Please make sure that no other tab or application is using the calculator.",
      TOO_MUCH_DATA: "You are writing too much data to your calculator. Please make sure that you are not writing more than 6MB of data. Try to remove some files or apps.",
    })
    .translations('fr', {
      TITLE: 'Dépôt d\'application N0110 non officiel',
      LEAD: 'Vous trouverez ici quelques application installables sur une calculatrice N110.',
      FIRMWARE: 'Pour installer un micrologiciel compatible, veuillez vous rendre ',
      DISCLAIM: 'Pour plus d\'informations (ou soumettre un problème) veuillez vous rendre ',
      HERE: 'ici',
      NO_WEB_USB: 'Votre navigateur ne supporte pas WebUSB, veuillez utiliser',
      SELECTED_APPLICATIONS: 'Applications sélectionnées',
      REMOVE: 'Supprimer',
      CUSTOM_FILE: 'Fichier local',
      INSTALLED: 'Sur votre calculatrice',
      FETCH_INSTALLED: 'Voir ce qui est installé',
      REFRESH: 'Actualiser',
      BACKUP: 'Télécharger une sauvegarde',
      READING: 'Lecture en cours, ne débranchez pas la calculatrice...',
      NOTHING_INSTALLED: 'Rien n\'est installé.',
      APPLICATION: 'Application',
      SPACE_USED: 'Espace utilisé',
      INSTALLED_DAMAGED: 'Des données non reconnues ont été trouvées. La liste et la sauvegarde peuvent être incomplètes, et l\'installation remplacera tout.',
      INSTALLED_HINT: 'Tout est conservé sauf ce que vous supprimez. Téléchargez une sauvegarde avant toute modification.',
      KEEP: 'Conserver',
      WILL_BE_REMOVED: 'Sera supprimé',
      WILL_BE_REPLACED: 'Sera remplacé',
      APPLY_CHANGES: 'Appliquer les modifications',
      VERIFYING: 'Vérification',
      VERIFY_FAILED: 'Les données écrites ne correspondent pas aux données envoyées. Veuillez réessayer.',
      INSTALLED_CHANGED: 'Le contenu de la calculatrice a changé depuis son affichage. Rien n\'a été écrit.',
      CANNOT_MOVE: '{{name}} n\'est pas dans le catalogue et ne peut donc pas être déplacée, et rien ne tient avant elle. Conservez ou ajoutez une application qui tient avant elle, ou supprimez-la. Rien n\'a été écrit.',
      ERASE: 'Effacer',
      ERASE_AND_INSTALL: 'Effacer et installer',
      WALLPAPER: 'Fond d\'écran',
      WALLPAPER_FILE: 'Fichier image',
      AVAILABLE_APPLICATIONS: 'Applications disponibles',
      ADD: 'Ajouter',
      ACKNOWLEDGMENTS: 'Remerciements',
      ALL_DONE: 'Terminé, cliquez ici pour recharger la page.',
      ERROR: 'Une erreur est survenue',
      PLEASE_RELOAD: 'Veuillez recharger la page',
      PROCESSING: "Traitement de",
      ADDING: "Ajout de",
      DFU_ERASING: "Effacement",
      DFU_COPYING: "Copie des fichiers",
      DFU_WROTE: "Terminé",
      TOO_MUCH_FILES: "Pas assez de place sur l'appareil",
      OR: "ou",
      CROP_IMAGE_TITLE: "Recadrer le fond d'écran",
      CROP_IMAGE_SAVE: "Sauvegarder",
      CANCEL: "Annuler",
      TOO_BIG_FILES: "Vous écrivez une grande quantité de fichiers sur votre calculatrice. Si vous utilisez une version récente d'Upsilon, vous devez passer par le bootloader (bouton de réinitialisation à l'arrière) pour vous assurer que les fichiers ne seront pas écrits dans du code en cours d'exécution.",
      UNABLE_TO_CLAIM_INTERFACE: "Impossible de réclamer l'interface. Veuillez vous assurer qu'aucun autre onglet ou application n'utilise la calculatrice.",
      TOO_MUCH_DATA: "Vous écrivez trop de données sur votre calculatrice. Veuillez vous assurer que vous n'écrivez pas plus de 6Mo de données. Essayez de supprimer des fichiers ou des applications.",
    })
    .registerAvailableLanguageKeys(['en', 'fr'], {
      'en_*': 'en',
      'fr_*': 'fr',
      '*': 'en',
    })
    .determinePreferredLanguage()
    .useSanitizeValueStrategy('sanitizeParameters');
});

