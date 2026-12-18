cask "kitdeck" do
  arch arm: "aarch64", intel: "x64"

  version "0.5.2"
  sha256 arm:   "c3e061b4f35b8e5589f183d108a71a6a99b0eada9997846f3e47aebfd0a4cd32",
         intel: "dad7068f4877e2ce1234076c9e0554c69d1aa4d834d8739d3e62be4ef099807c"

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
