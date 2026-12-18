cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.4.0"
  sha256 arm:   "7fc935a26a7afd3bf8b00dda0a87b27618e3c3d795b044479bf44ae3ba4b04cf",
         intel: "c87355cb8d34e5da8ff29f2ce069daa06058362e915645b616b895458f501c27"

  url "https://github.com/dev-aiden/kitdeck/releases/download/v#{version}/Kitdeck_#{version}_#{arch}.dmg"
  name "Kitdeck"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/kitdeck"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Kitdeck.app"

  zap trash: [
    "~/.kitdeck",
    "~/Library/Application Support/dev.aiden.kitdeck",
    "~/Library/Caches/dev.aiden.kitdeck",
    "~/Library/Preferences/dev.aiden.kitdeck.plist",
  ]
end
