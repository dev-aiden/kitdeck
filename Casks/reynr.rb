cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.8"
  sha256 arm:   "b58743a493d421a4543d7c4ae9423788ff35db210a282ebdc0039bf86925879f",
         intel: "f5e8ab2a3d696781c5e561718d004a750c4539c0f792ab56fdbf59268c38ab3d"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
