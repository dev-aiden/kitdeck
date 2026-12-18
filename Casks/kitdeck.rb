cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.4.3"
  sha256 arm:   "1c637dcad3c0f127054f1cc9d3f7556d9eaeb3d79d3160149e69bd0ed7a3884b",
         intel: "50540bc67c0edeb771a948e9887d3d711daa680edb939275cfb52d101685df8f"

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
