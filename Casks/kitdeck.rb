cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.4.1"
  sha256 arm:   "eb252bc7b9d306280c64c5f4b921fc3982bbe7054f5b04222c753632de1fb51b",
         intel: "f175711498ebc24872593fd95fe8eebac18c3a89b5860de3342e7641f390e3ff"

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
